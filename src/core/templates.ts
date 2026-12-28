import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathExists } from './spec-parser.js';
import { lstatSafe } from './symlink-safety.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Synchronously resolve the rc-flow package root reliably from `src/core/` (Vitest),
 * `dist/core/` (published CLI), or `dist-evals/src/core/` (eval runner).
 */
export function getPackageRootSync(): string {
  const candidates = [
    path.resolve(__dirname, '..', '..'),
    path.resolve(__dirname, '..', '..', '..')
  ];
  for (const dir of candidates) {
    if (fsSync.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
  }
  return path.resolve(__dirname, '..', '..');
}

/**
 * Resolve the rc-flow package root reliably from `src/core/` (Vitest),
 * `dist/core/` (published CLI), or `dist-evals/src/core/` (eval runner).
 */
export async function getPackageRoot(): Promise<string> {
  const candidates = [
    path.resolve(__dirname, '..', '..'),
    path.resolve(__dirname, '..', '..', '..')
  ];
  for (const dir of candidates) {
    if (await pathExists(path.join(dir, 'package.json'))) {
      return dir;
    }
  }
  return path.resolve(__dirname, '..', '..');
}

/**
 * Read the current rc-flow package version dynamically from package.json.
 */
export function getPackageVersion(): string {
  try {
    const raw = fsSync.readFileSync(path.join(getPackageRootSync(), 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.length > 0
      ? parsed.version
      : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * Symlink-safe single-file copy:
 * - Uses `lstat` so dangling symlinks are detected and never followed.
 * - When `overwrite` is false, any existing entry (regular file, directory, or symlink) is preserved.
 * - When `overwrite` is true, symlinks are unlinked before copying so the symlink target is never modified.
 */
export async function copyFileSafe(
  src: string,
  dest: string,
  options: { overwrite?: boolean } = {}
): Promise<boolean> {
  const destStat = await lstatSafe(dest);
  if (destStat) {
    if (!options.overwrite) return false;
    if (destStat.isSymbolicLink()) {
      await fs.unlink(dest);
    } else if (destStat.isDirectory()) {
      await fs.rm(dest, { recursive: true, force: true });
    }
  }
  await fs.copyFile(src, dest);
  return true;
}

export async function copyDirRecursive(
  src: string,
  dest: string,
  options: { overwrite?: boolean } = {}
): Promise<string[]> {
  const copied: string[] = [];
  const destStat = await lstatSafe(dest);
  if (destStat) {
    if (destStat.isSymbolicLink()) {
      if (!options.overwrite) return copied;
      await fs.unlink(dest);
      await fs.mkdir(dest, { recursive: true });
    } else if (!destStat.isDirectory()) {
      if (!options.overwrite) return copied;
      await fs.rm(dest, { recursive: true, force: true });
      await fs.mkdir(dest, { recursive: true });
    }
  } else {
    await fs.mkdir(dest, { recursive: true });
  }

  const entries = await fs.readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copied.push(...(await copyDirRecursive(srcPath, destPath, options)));
    } else if (entry.isFile()) {
      if (await copyFileSafe(srcPath, destPath, options)) {
        copied.push(destPath);
      }
    }
  }

  return copied;
}

export interface LoadedTemplate {
  content: string;
  source: string;
}

/**
 * Load a change template with project-level override precedence:
 * 1. `<rootDir>/specs/templates/<name>` (Git-shared project overrides, tried in candidate order)
 * 2. `<pkgRoot>/templates/change/<name>` (built-in rc-flow defaults, tried in candidate order)
 */
export async function loadChangeTemplate(
  rootDir: string,
  candidateNames: string[]
): Promise<LoadedTemplate> {
  const projectTemplateDir = path.join(path.resolve(rootDir), 'specs', 'templates');
  for (const name of candidateNames) {
    const projectPath = path.join(projectTemplateDir, name);
    if (await pathExists(projectPath)) {
      return {
        content: await fs.readFile(projectPath, 'utf8'),
        source: projectPath
      };
    }
  }

  const pkgRoot = await getPackageRoot();
  const builtinTemplateDir = path.join(pkgRoot, 'templates', 'change');
  for (const name of candidateNames) {
    const builtinPath = path.join(builtinTemplateDir, name);
    if (await pathExists(builtinPath)) {
      return {
        content: await fs.readFile(builtinPath, 'utf8'),
        source: builtinPath
      };
    }
  }

  throw new Error(
    `No change template found for [${candidateNames.join(', ')}] in specs/templates/ or built-in templates/change/.`
  );
}

/**
 * Render `{{key}}` placeholders in a single pass.
 * Unknown placeholders are preserved verbatim; replacement values with `$` are treated literally.
 */
export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? (vars[key] ?? '') : match
  );
}
