import fs from 'node:fs/promises';
import path from 'node:path';
import {
  STATIC_HARNESS_LINKS,
  checkGitignoreHygiene,
  inspectSkillsParentTopology,
  syncHarnessLinks,
  type GitignoreWarning
} from '../core/harness-links.js';
import {
  fileMapsEqual,
  hashDirectoryFiles,
  readSkillManifest,
  writeSkillManifest,
  type SkillManifest
} from '../core/skill-manifest.js';
import { pathExists } from '../core/spec-parser.js';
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

export interface InitOptions {
  rootDir: string;
  skills?: 'core' | 'all';
  force?: boolean;
}

export interface InitResult {
  createdDirs: string[];
  createdFiles: string[];
  installedSkills: string[];
  links: Awaited<ReturnType<typeof syncHarnessLinks>>;
  gitignoreWarnings: GitignoreWarning[];
}

export const CORE_SKILLS: readonly string[] = [
  'rc-explore',
  'rc-plan',
  'rc-gate',
  'rc-apply',
  'rc-review',
  'rc-pr',
  'rc-archive',
  'rc-debug',
  'rc-tidy'
];

/**
 * Create a relative directory under `rootDir` only when neither the target nor any
 * intermediate path segment inside `rootDir` is a symlink or regular file.
 */
async function ensureDirSafe(rootDir: string, relDir: string): Promise<boolean> {
  const segments = relDir.split('/').filter(Boolean);
  let cursor = rootDir;
  let allExist = true;

  for (const seg of segments) {
    cursor = path.join(cursor, seg);
    const stat = await lstatSafe(cursor);
    if (!stat) {
      allExist = false;
      break;
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      return false;
    }
  }

  if (allExist) return false;
  await fs.mkdir(path.join(rootDir, relDir), { recursive: true });
  return true;
}

async function hasReverseInstructionSymlink(rootDir: string): Promise<boolean> {
  for (const spec of STATIC_HARNESS_LINKS) {
    const check = await detectLinkCycleConflict(rootDir, spec.linkPath, spec.targetRelative);
    if (check.isConflict) {
      return true;
    }
  }
  return false;
}

export async function runInit(options: InitOptions): Promise<InitResult> {
  const start = Date.now();
  const rootDir = path.resolve(options.rootDir);
  const pkgRoot = await getPackageRoot();

  const createdDirs: string[] = [];
  const createdFiles: string[] = [];
  const installedSkills: string[] = [];

  const requiredDirs = [
    'specs/domains',
    'specs/changes',
    'specs/research',
    'specs/findings',
    'specs/archive',
    '.agents/skills'
  ];

  for (const relDir of requiredDirs) {
    if (await ensureDirSafe(rootDir, relDir)) {
      createdDirs.push(relDir);
    }
  }

  // Copy specs/README.md template (symlink-safe: never follows dangling symlinks)
  const specsReadmeDest = path.join(rootDir, 'specs', 'README.md');
  const specsReadmeSrc = path.join(pkgRoot, 'templates', 'specs', 'README.md');
  const specsDirStat = await lstatSafe(path.join(rootDir, 'specs'));
  if (
    specsDirStat?.isDirectory() &&
    !specsDirStat.isSymbolicLink() &&
    (await pathExists(specsReadmeSrc))
  ) {
    if (await copyFileSafe(specsReadmeSrc, specsReadmeDest, { overwrite: options.force })) {
      createdFiles.push('specs/README.md');
    }
  }

  // Copy AGENTS.md template (refuse if AGENTS.md is a reverse/cyclic symlink to CLAUDE.md or Copilot instructions)
  const agentsDest = path.join(rootDir, 'AGENTS.md');
  const agentsSrc = path.join(pkgRoot, 'templates', 'AGENTS.md');
  if (await pathExists(agentsSrc)) {
    const agentsStat = await lstatSafe(agentsDest);
    const blockedByReverseSymlink =
      Boolean(agentsStat?.isSymbolicLink()) && (await hasReverseInstructionSymlink(rootDir));

    if (!blockedByReverseSymlink) {
      if (await copyFileSafe(agentsSrc, agentsDest, { overwrite: options.force })) {
        createdFiles.push('AGENTS.md');
      }
    }
  }

  // Install skills from package skills/ into .agents/skills/
  // Skip if `.agents` or `.agents/skills` has a reverse/cyclic skills directory topology
  // or is a dangling/non-directory symlink.
  const srcSkillsDir = path.join(pkgRoot, 'skills');
  const skillsParent = await inspectSkillsParentTopology(rootDir);
  const agentsSkillsTrace = await resolvePathTrace(path.join(rootDir, '.agents', 'skills'));
  const canInstallSkills =
    skillsParent.kind !== 'conflict-cycle' &&
    !agentsSkillsTrace.hasCycle &&
    agentsSkillsTrace.exists &&
    Boolean(agentsSkillsTrace.finalStat?.isDirectory());

  const mode = options.skills ?? 'all';
  const manifestSkills: SkillManifest['skills'] = {};

  if (canInstallSkills && (await pathExists(srcSkillsDir))) {
    const existingManifest = (await readSkillManifest(rootDir)).manifest;
    if (existingManifest) {
      Object.assign(manifestSkills, existingManifest.skills);
    }

    const entries = await fs.readdir(srcSkillsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (mode === 'core' && !CORE_SKILLS.includes(entry.name)) continue;

      const perSkillConflict = await detectLinkCycleConflict(
        rootDir,
        path.join('.claude', 'skills', entry.name),
        path.join('..', '..', '.agents', 'skills', entry.name)
      );
      if (perSkillConflict.isConflict) continue;

      const destSkillDir = path.join(rootDir, '.agents', 'skills', entry.name);
      const destSkillStat = await lstatSafe(destSkillDir);
      if (destSkillStat?.isSymbolicLink() && !options.force) continue;

      const srcSkillDir = path.join(srcSkillsDir, entry.name);
      await copyDirRecursive(srcSkillDir, destSkillDir, {
        overwrite: options.force
      });
      installedSkills.push(entry.name);

      // Record baseline hash only when installed files cleanly match the built-in skill
      const [srcHash, destHash] = await Promise.all([
        hashDirectoryFiles(srcSkillDir),
        hashDirectoryFiles(destSkillDir)
      ]);
      if (destHash.symlinkPaths.length === 0 && fileMapsEqual(destHash.files, srcHash.files)) {
        manifestSkills[entry.name] = { files: srcHash.files };
      }
    }
  }

  // Sync cross-harness symlinks and check .gitignore hygiene
  const links = await syncHarnessLinks(rootDir, { force: options.force });
  const gitignoreWarnings = await checkGitignoreHygiene(rootDir);
  const hasCycleConflict = links.some((l) => l.state === 'conflict-cycle');

  if (!hasCycleConflict && installedSkills.length > 0 && Object.keys(manifestSkills).length > 0) {
    await writeSkillManifest(rootDir, {
      schemaVersion: 1,
      rcFlowVersion: getPackageVersion(),
      skillsBundle: mode,
      skills: manifestSkills
    });
  }

  await recordTelemetry(rootDir, {
    stage: 'init',
    durationMs: Date.now() - start,
    exitCode: hasCycleConflict ? 1 : 0,
    metadata: { skillsInstalled: installedSkills.length, hasCycleConflict }
  });

  return {
    createdDirs,
    createdFiles,
    installedSkills: installedSkills.sort(),
    links,
    gitignoreWarnings
  };
}
