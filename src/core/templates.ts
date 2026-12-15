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
