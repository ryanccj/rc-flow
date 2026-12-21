import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathExists } from './spec-parser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Resolve the rc-flow package root reliably from either `src/core/` (Vitest)
 * or `dist/src/core/` (compiled CLI).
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

export async function copyDirRecursive(
  src: string,
  dest: string,
  options: { overwrite?: boolean } = {}
): Promise<string[]> {
  const copied: string[] = [];
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copied.push(...(await copyDirRecursive(srcPath, destPath, options)));
    } else if (entry.isFile()) {
      if (!options.overwrite && (await pathExists(destPath))) continue;
      await fs.copyFile(srcPath, destPath);
      copied.push(destPath);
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
