import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { lstatSafe } from './symlink-safety.js';

export const MANIFEST_RELATIVE_PATH = path.join('.agents', '.rc-flow-manifest.json');

const SkillManifestEntrySchema = z.object({
  files: z.record(z.string(), z.string())
});

export const SkillManifestSchema = z.object({
  schemaVersion: z.literal(1),
  rcFlowVersion: z.string().min(1),
  skillsBundle: z.enum(['all', 'core']),
  skills: z.record(z.string(), SkillManifestEntrySchema)
});

export type SkillManifest = z.infer<typeof SkillManifestSchema>;

export interface DirectoryHashResult {
  files: Record<string, string>;
  symlinkPaths: string[];
}

export interface FileMapDiff {
  changed: string[];
  removed: string[];
  added: string[];
}

export function hashBufferSha256(buf: Buffer): string {
  return `sha256:${crypto.createHash('sha256').update(buf).digest('hex')}`;
}

/**
 * Recursively hash regular files under `dirPath` without ever following symlinks.
 * Keys are sorted POSIX relative paths (e.g. `SKILL.md`, `templates/k8s-verify.SKILL.md`).
 */
export async function hashDirectoryFiles(dirPath: string): Promise<DirectoryHashResult> {
  const files: Record<string, string> = {};
  const symlinkPaths: string[] = [];

  const rootStat = await lstatSafe(dirPath);
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    return { files, symlinkPaths };
  }

  async function walk(absDir: string, relPrefix: string): Promise<void> {
    const entries = await fs.readdir(absDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const absPath = path.join(absDir, entry.name);
      const relPosix = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const stat = await lstatSafe(absPath);
      if (!stat) continue;

      if (stat.isSymbolicLink()) {
        symlinkPaths.push(relPosix);
        continue;
      }
      if (stat.isDirectory()) {
        await walk(absPath, relPosix);
      } else if (stat.isFile()) {
        const content = await fs.readFile(absPath);
        files[relPosix] = hashBufferSha256(content);
      }
    }
  }

  await walk(dirPath, '');
  return { files, symlinkPaths: symlinkPaths.sort() };
}

export function fileMapsEqual(a: Record<string, string>, b: Record<string, string>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || a[key] !== b[key]) {
      return false;
    }
  }
  return true;
}

export function diffFileMaps(
  current: Record<string, string>,
  baseline: Record<string, string>
): FileMapDiff {
  const changed: string[] = [];
  const removed: string[] = [];
  const added: string[] = [];

  const allKeys = [...new Set([...Object.keys(current), ...Object.keys(baseline)])].sort();
  for (const key of allKeys) {
    const inCurrent = Object.prototype.hasOwnProperty.call(current, key);
    const inBaseline = Object.prototype.hasOwnProperty.call(baseline, key);
    if (inCurrent && inBaseline) {
      if (current[key] !== baseline[key]) changed.push(key);
    } else if (inCurrent && !inBaseline) {
      added.push(key);
    } else if (!inCurrent && inBaseline) {
      removed.push(key);
    }
  }

  return { changed, removed, added };
}

export async function listBuiltinSkillNames(pkgRoot: string): Promise<string[]> {
  const srcSkillsDir = path.join(pkgRoot, 'skills');
  const stat = await lstatSafe(srcSkillsDir);
  if (!stat?.isDirectory()) return [];
  const entries = await fs.readdir(srcSkillsDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

export async function readSkillManifest(
  rootDir: string
): Promise<{ manifest: SkillManifest | null; error?: string }> {
  const manifestPath = path.join(path.resolve(rootDir), MANIFEST_RELATIVE_PATH);
  const stat = await lstatSafe(manifestPath);
  if (!stat) return { manifest: null };
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return {
      manifest: null,
      error: `${MANIFEST_RELATIVE_PATH} is a symlink or non-regular file; ignoring manifest`
    };
  }

  try {
    const raw = await fs.readFile(manifestPath, 'utf8');
    const parsedJson: unknown = JSON.parse(raw);
    const validated = SkillManifestSchema.safeParse(parsedJson);
    if (!validated.success) {
      return {
        manifest: null,
        error: `${MANIFEST_RELATIVE_PATH} failed schema validation; ignoring manifest`
      };
    }
    return { manifest: validated.data };
  } catch (err) {
    return {
      manifest: null,
      error: `Failed to read ${MANIFEST_RELATIVE_PATH}: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export async function writeSkillManifest(
  rootDir: string,
  manifest: SkillManifest
): Promise<boolean> {
  const absRoot = path.resolve(rootDir);
  const agentsDir = path.join(absRoot, '.agents');
  const agentsStat = await lstatSafe(agentsDir);
  if (!agentsStat) {
    await fs.mkdir(agentsDir, { recursive: true });
  } else if (agentsStat.isSymbolicLink() || !agentsStat.isDirectory()) {
    return false;
  }

  const manifestPath = path.join(absRoot, MANIFEST_RELATIVE_PATH);
  const existingStat = await lstatSafe(manifestPath);
  if (existingStat && (existingStat.isSymbolicLink() || !existingStat.isFile())) {
    return false;
  }

  // Produce deterministic sorted-key JSON for clean git diffs
  const sortedSkills: SkillManifest['skills'] = {};
  for (const skillName of Object.keys(manifest.skills).sort()) {
    const entry = manifest.skills[skillName];
    if (!entry) continue;
    const sortedFiles: Record<string, string> = {};
    for (const relFile of Object.keys(entry.files).sort()) {
      const hash = entry.files[relFile];
      if (hash !== undefined) sortedFiles[relFile] = hash;
    }
    sortedSkills[skillName] = { files: sortedFiles };
  }

  const normalized: SkillManifest = {
    schemaVersion: 1,
    rcFlowVersion: manifest.rcFlowVersion,
    skillsBundle: manifest.skillsBundle,
    skills: sortedSkills
  };

  await fs.writeFile(manifestPath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  return true;
}
