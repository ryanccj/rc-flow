import fs from 'node:fs/promises';
import path from 'node:path';
import {
  checkGitignoreHygiene,
  checkHarnessLinks,
  inspectSkillsParentTopology,
  syncHarnessLinks,
  type GitignoreWarning,
  type LinkStatus
} from '../core/harness-links.js';
import {
  diffFileMaps,
  fileMapsEqual,
  hashDirectoryFiles,
  listBuiltinSkillNames,
  readSkillManifest,
  writeSkillManifest,
  type SkillManifest
} from '../core/skill-manifest.js';
import {
  detectLinkCycleConflict,
  lstatSafe,
  resolvePathTrace
} from '../core/symlink-safety.js';
import { recordTelemetry } from '../core/telemetry.js';
import {
  copyDirRecursive,
  copyFileSafe,
  getPackageRoot,
  getPackageVersion
} from '../core/templates.js';
import { CORE_SKILLS } from './init.js';

export type SkillUpdateStatus =
  | 'updated'
  | 'added'
  | 'unchanged'
  | 'skipped-modified'
  | 'skipped-legacy'
  | 'skipped-conflict';

export interface SkillUpdateEntry {
  skill: string;
  status: SkillUpdateStatus;
  detail: string;
  changedFiles?: string[];
}

export interface UpdateOptions {
  rootDir: string;
  dryRun?: boolean;
  skills?: 'all' | 'core';
  only?: string[];
  force?: boolean;
}

export interface UpdateResult {
  ok: boolean;
  dryRun: boolean;
  packageVersion: string;
  previousVersion: string | null;
  manifestPresent: boolean;
  entries: SkillUpdateEntry[];
  availableNotInstalled: string[];
  links: LinkStatus[];
  gitignoreWarnings: GitignoreWarning[];
  hasCycleConflict: boolean;
}

async function ensureSubdirSafe(baseDir: string, relDirPosix: string): Promise<boolean> {
  if (!relDirPosix || relDirPosix === '.') return true;
  const segments = relDirPosix.split('/').filter(Boolean);
  let cursor = baseDir;
  for (const seg of segments) {
    cursor = path.join(cursor, seg);
    const stat = await lstatSafe(cursor);
    if (!stat) {
      await fs.mkdir(cursor);
    } else if (stat.isSymbolicLink() || !stat.isDirectory()) {
      return false;
    }
  }
  return true;
}

async function pruneEmptyParents(startDir: string, stopDir: string): Promise<void> {
  let cursor = startDir;
  const resolvedStop = path.resolve(stopDir);
  while (path.resolve(cursor) !== resolvedStop) {
    const stat = await lstatSafe(cursor);
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) break;
    const entries = await fs.readdir(cursor);
    if (entries.length > 0) break;
    await fs.rmdir(cursor);
    cursor = path.dirname(cursor);
  }
}

async function applySkillFilesUpdate(
  srcSkillDir: string,
  destSkillDir: string,
  pkgFiles: Record<string, string>,
  baselineFiles?: Record<string, string>
): Promise<void> {
  for (const relPosix of Object.keys(pkgFiles).sort()) {
    const parts = relPosix.split('/');
    const relParent = parts.slice(0, -1).join('/');
    if (!(await ensureSubdirSafe(destSkillDir, relParent))) {
      // If a parent segment is a symlink/file under --force, unlink/remove it before recreating
      const parentAbs = path.join(destSkillDir, ...parts.slice(0, -1));
      const parentStat = await lstatSafe(parentAbs);
      if (parentStat?.isSymbolicLink()) {
        await fs.unlink(parentAbs);
      } else if (parentStat) {
        await fs.rm(parentAbs, { recursive: true, force: true });
      }
      await fs.mkdir(parentAbs, { recursive: true });
    }
    const srcFile = path.join(srcSkillDir, ...parts);
    const destFile = path.join(destSkillDir, ...parts);
    await copyFileSafe(srcFile, destFile, { overwrite: true });
  }

  if (baselineFiles) {
    for (const relPosix of Object.keys(baselineFiles).sort()) {
      if (Object.prototype.hasOwnProperty.call(pkgFiles, relPosix)) continue;
      const staleAbs = path.join(destSkillDir, ...relPosix.split('/'));
      const staleStat = await lstatSafe(staleAbs);
      if (staleStat && !staleStat.isDirectory()) {
        await fs.unlink(staleAbs);
        await pruneEmptyParents(path.dirname(staleAbs), destSkillDir);
      }
    }
  }
}

function summarizeDiffFiles(
  diff: ReturnType<typeof diffFileMaps>,
  symlinkPaths: string[]
): string[] {
  const items: string[] = [];
  for (const f of diff.changed) items.push(`modified:${f}`);
  for (const f of diff.added) items.push(`added:${f}`);
  for (const f of diff.removed) items.push(`removed:${f}`);
  for (const f of symlinkPaths) items.push(`symlink:${f}`);
  return items;
}

export async function runUpdate(options: UpdateOptions): Promise<UpdateResult> {
  const start = Date.now();
  const rootDir = path.resolve(options.rootDir);
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const pkgRoot = await getPackageRoot();
  const packageVersion = getPackageVersion();
  const srcSkillsDir = path.join(pkgRoot, 'skills');
  const builtinSkills = await listBuiltinSkillNames(pkgRoot);
  const builtinSet = new Set(builtinSkills);

  if (options.skills && options.skills !== 'all' && options.skills !== 'core') {
    throw new Error(`Invalid --skills value "${String(options.skills)}". Expected "all" or "core".`);
  }

  const normalizedOnly = options.only
    ? [...new Set(options.only.map((s) => s.trim()).filter(Boolean))]
    : [];
  if (normalizedOnly.length > 0) {
    const unknown = normalizedOnly.filter((name) => !builtinSet.has(name));
    if (unknown.length > 0) {
      throw new Error(
        `Unknown built-in skill(s): ${unknown.join(', ')}. Available built-in skills: ${builtinSkills.join(', ')}`
      );
    }
  }

  const { manifest } = await readSkillManifest(rootDir);
  const agentsSkillsDir = path.join(rootDir, '.agents', 'skills');

  // Guard against reverse/cyclic skills directory topology before any mutation
  const skillsParent = await inspectSkillsParentTopology(rootDir);
  const agentsSkillsTrace = await resolvePathTrace(agentsSkillsDir);

  if (skillsParent.kind === 'conflict-cycle' || agentsSkillsTrace.hasCycle) {
    const links = await checkHarnessLinks(rootDir);
    const gitignoreWarnings = await checkGitignoreHygiene(rootDir);
    if (!dryRun) {
      await recordTelemetry(rootDir, {
        stage: 'update',
        durationMs: Date.now() - start,
        exitCode: 1,
        metadata: { hasCycleConflict: true }
      });
    }
    return {
      ok: false,
      dryRun,
      packageVersion,
      previousVersion: manifest?.rcFlowVersion ?? null,
      manifestPresent: Boolean(manifest),
      entries: [],
      availableNotInstalled: builtinSkills,
      links,
      gitignoreWarnings,
      hasCycleConflict: true
    };
  }

  // Discover currently installed built-in skills
  const installedBuiltinSet = new Set<string>();
  const agentsSkillsStat = await lstatSafe(agentsSkillsDir);
  if (agentsSkillsStat && !agentsSkillsStat.isSymbolicLink() && agentsSkillsStat.isDirectory()) {
    for (const skill of builtinSkills) {
      const stat = await lstatSafe(path.join(agentsSkillsDir, skill));
      if (stat) installedBuiltinSet.add(skill);
    }
  }

  // Determine which built-in skills are in scope for this update
  let targetSkills: string[];
  if (normalizedOnly.length > 0) {
    targetSkills = [...normalizedOnly].sort();
  } else if (options.skills === 'all') {
    targetSkills = [...builtinSkills];
  } else if (options.skills === 'core') {
    const merged = new Set<string>([...installedBuiltinSet]);
    for (const coreSkill of CORE_SKILLS) {
      if (builtinSet.has(coreSkill)) merged.add(coreSkill);
    }
    targetSkills = [...merged].sort();
  } else {
    targetSkills = [...installedBuiltinSet].sort();
  }

  // Ensure .agents/skills directory exists when adding skills in non-dry-run mode
  if (!dryRun && targetSkills.length > 0 && !agentsSkillsStat) {
    const agentsDirStat = await lstatSafe(path.join(rootDir, '.agents'));
    if (!agentsDirStat || (!agentsDirStat.isSymbolicLink() && agentsDirStat.isDirectory())) {
      await fs.mkdir(agentsSkillsDir, { recursive: true });
    }
  }

  const nextManifestSkills: SkillManifest['skills'] = {};
  if (manifest) {
    // Keep tracked entries only for built-in skills that still exist in .agents/skills/
    for (const [skillName, entry] of Object.entries(manifest.skills)) {
      if (installedBuiltinSet.has(skillName)) {
        nextManifestSkills[skillName] = entry;
      }
    }
  }

  const entries: SkillUpdateEntry[] = [];
  let hasCycleConflict = false;
  const installedAfter = new Set<string>(installedBuiltinSet);

  for (const skill of targetSkills) {
    const perSkillConflict = await detectLinkCycleConflict(
      rootDir,
      path.join('.claude', 'skills', skill),
      path.join('..', '..', '.agents', 'skills', skill)
    );
    if (perSkillConflict.isConflict) {
      hasCycleConflict = true;
      entries.push({
        skill,
        status: 'skipped-conflict',
        detail: perSkillConflict.detail ?? 'Reverse or cyclic symlink conflict detected'
      });
      continue;
    }

    const srcSkillDir = path.join(srcSkillsDir, skill);
    const destSkillDir = path.join(agentsSkillsDir, skill);
    const pkgHash = await hashDirectoryFiles(srcSkillDir);
    const destStat = await lstatSafe(destSkillDir);

    if (!destStat) {
      if (!dryRun) {
        await copyDirRecursive(srcSkillDir, destSkillDir, { overwrite: true });
      }
      nextManifestSkills[skill] = { files: pkgHash.files };
      installedAfter.add(skill);
      entries.push({
        skill,
        status: 'added',
        detail: dryRun ? 'Would install missing built-in skill' : 'Installed missing built-in skill'
      });
      continue;
    }

    if (destStat.isSymbolicLink() || !destStat.isDirectory()) {
      if (!force) {
        entries.push({
          skill,
          status: 'skipped-conflict',
          detail: 'Skill path is a symlink or file; pass --force to replace with built-in skill'
        });
        continue;
      }
      if (!dryRun) {
        if (destStat.isSymbolicLink()) {
          await fs.unlink(destSkillDir);
        } else {
          await fs.rm(destSkillDir, { recursive: true, force: true });
        }
        await copyDirRecursive(srcSkillDir, destSkillDir, { overwrite: true });
      }
      nextManifestSkills[skill] = { files: pkgHash.files };
      installedAfter.add(skill);
      entries.push({
        skill,
        status: 'updated',
        detail: dryRun
          ? 'Would replace symlink/file with built-in skill (--force)'
          : 'Replaced symlink/file with built-in skill (--force)'
      });
      continue;
    }

    const destHash = await hashDirectoryFiles(destSkillDir);
    if (destHash.symlinkPaths.length === 0 && fileMapsEqual(destHash.files, pkgHash.files)) {
      nextManifestSkills[skill] = { files: pkgHash.files };
      entries.push({
        skill,
        status: 'unchanged',
        detail: 'Already up to date'
      });
      continue;
    }

    const baselineEntry = manifest?.skills[skill];

    if (
      baselineEntry &&
      destHash.symlinkPaths.length === 0 &&
      fileMapsEqual(destHash.files, baselineEntry.files)
    ) {
      // Unmodified since previous rc init/update -> safe to auto-update
      const pkgDiff = diffFileMaps(pkgHash.files, baselineEntry.files);
      const changedFiles = summarizeDiffFiles(pkgDiff, []);
      if (!dryRun) {
        await applySkillFilesUpdate(srcSkillDir, destSkillDir, pkgHash.files, baselineEntry.files);
      }
      nextManifestSkills[skill] = { files: pkgHash.files };
      entries.push({
        skill,
        status: 'updated',
        detail: dryRun
          ? 'Would update unmodified built-in skill'
          : 'Updated unmodified built-in skill',
        changedFiles
      });
      continue;
    }

    if (baselineEntry) {
      // Installed directory differs from manifest baseline -> user customized locally
      const userDiff = diffFileMaps(destHash.files, baselineEntry.files);
      const changedFiles = summarizeDiffFiles(userDiff, destHash.symlinkPaths);
      if (!force) {
        entries.push({
          skill,
          status: 'skipped-modified',
          detail: 'Locally modified; skipped to preserve customizations (pass --force to overwrite)',
          changedFiles
        });
        continue;
      }

      if (!dryRun) {
        await applySkillFilesUpdate(srcSkillDir, destSkillDir, pkgHash.files, baselineEntry.files);
      }
      nextManifestSkills[skill] = { files: pkgHash.files };
      entries.push({
        skill,
        status: 'updated',
        detail: dryRun
          ? 'Would overwrite locally modified built-in skill (--force)'
          : 'Overwrote locally modified built-in skill (--force)',
        changedFiles
      });
      continue;
    }

    // No manifest baseline (legacy pre-manifest install or previously skipped at init)
    const legacyDiff = diffFileMaps(destHash.files, pkgHash.files);
    const changedFiles = summarizeDiffFiles(legacyDiff, destHash.symlinkPaths);
    if (!force) {
      entries.push({
        skill,
        status: 'skipped-legacy',
        detail:
          'No manifest baseline and differs from built-in; skipped for safety (pass --force to overwrite)',
        changedFiles
      });
      continue;
    }

    if (!dryRun) {
      await applySkillFilesUpdate(srcSkillDir, destSkillDir, pkgHash.files);
    }
    nextManifestSkills[skill] = { files: pkgHash.files };
    entries.push({
      skill,
      status: 'updated',
      detail: dryRun
        ? 'Would overwrite legacy built-in skill (--force)'
        : 'Overwrote legacy built-in skill (--force)',
      changedFiles
    });
  }

  const links = dryRun
    ? await checkHarnessLinks(rootDir)
    : await syncHarnessLinks(rootDir, { force });
  const gitignoreWarnings = await checkGitignoreHygiene(rootDir);
  hasCycleConflict = hasCycleConflict || links.some((l) => l.state === 'conflict-cycle');

  const resolvedBundle: 'all' | 'core' =
    options.skills ??
    manifest?.skillsBundle ??
    (builtinSkills.every((s) => installedAfter.has(s)) ? 'all' : 'core');

  if (!dryRun && !hasCycleConflict && Object.keys(nextManifestSkills).length > 0) {
    await writeSkillManifest(rootDir, {
      schemaVersion: 1,
      rcFlowVersion: packageVersion,
      skillsBundle: resolvedBundle,
      skills: nextManifestSkills
    });
  }

  const availableNotInstalled = builtinSkills.filter((skill) => !installedAfter.has(skill));

  if (!dryRun) {
    await recordTelemetry(rootDir, {
      stage: 'update',
      durationMs: Date.now() - start,
      exitCode: hasCycleConflict ? 1 : 0,
      metadata: {
        updated: entries.filter((e) => e.status === 'updated').length,
        added: entries.filter((e) => e.status === 'added').length,
        skipped: entries.filter((e) => e.status.startsWith('skipped-')).length,
        hasCycleConflict
      }
    });
  }

  return {
    ok: !hasCycleConflict,
    dryRun,
    packageVersion,
    previousVersion: manifest?.rcFlowVersion ?? null,
    manifestPresent: Boolean(manifest),
    entries,
    availableNotInstalled,
    links,
    gitignoreWarnings,
    hasCycleConflict
  };
}
