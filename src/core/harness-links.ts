import fs from 'node:fs/promises';
import path from 'node:path';
import { pathExists } from './spec-parser.js';

export interface LinkSpec {
  harness: string;
  linkPath: string;
  targetRelative: string;
  isDir: boolean;
}

export interface LinkStatus {
  harness: string;
  linkPath: string;
  targetRelative: string;
  state: 'ok' | 'missing' | 'wrong-target' | 'conflict-file' | 'broken-target';
  detail: string;
}

/**
 * Granular cross-harness symlinks:
 * - Single source of truth: AGENTS.md and .agents/skills/
 * - Claude Code: CLAUDE.md -> AGENTS.md, .claude/skills -> ../.agents/skills
 *   (NEVER symlinks the entire .claude/ directory so settings.local.json and hooks stay safe)
 * - GitHub Copilot: .github/copilot-instructions.md -> ../AGENTS.md
 * - Codex & Antigravity: read AGENTS.md and .agents/skills/ natively
 */
export function getHarnessLinks(): LinkSpec[] {
  return [
    {
      harness: 'Claude Code (instructions)',
      linkPath: 'CLAUDE.md',
      targetRelative: 'AGENTS.md',
      isDir: false
    },
    {
      harness: 'Claude Code (skills)',
      linkPath: path.join('.claude', 'skills'),
      targetRelative: path.join('..', '.agents', 'skills'),
      isDir: true
    },
    {
      harness: 'GitHub Copilot (instructions)',
      linkPath: path.join('.github', 'copilot-instructions.md'),
      targetRelative: path.join('..', 'AGENTS.md'),
      isDir: false
    }
  ];
}

export async function checkHarnessLinks(rootDir: string): Promise<LinkStatus[]> {
  const results: LinkStatus[] = [];

  for (const spec of getHarnessLinks()) {
    const absLink = path.join(rootDir, spec.linkPath);
    const absTarget = path.resolve(path.dirname(absLink), spec.targetRelative);
    const targetExists = await pathExists(absTarget);

    try {
      const stat = await fs.lstat(absLink);
      if (!stat.isSymbolicLink()) {
        results.push({
          harness: spec.harness,
          linkPath: spec.linkPath,
          targetRelative: spec.targetRelative,
          state: 'conflict-file',
          detail: 'Exists as a regular file/directory (not a symlink); use --force to replace'
        });
        continue;
      }

      const currentTarget = await fs.readlink(absLink);
      const resolvedCurrent = path.resolve(path.dirname(absLink), currentTarget);
      if (resolvedCurrent !== absTarget) {
        results.push({
          harness: spec.harness,
          linkPath: spec.linkPath,
          targetRelative: spec.targetRelative,
          state: 'wrong-target',
          detail: `Points to ${currentTarget}, expected ${spec.targetRelative}`
        });
        continue;
      }

      if (!targetExists) {
        results.push({
          harness: spec.harness,
          linkPath: spec.linkPath,
          targetRelative: spec.targetRelative,
          state: 'broken-target',
          detail: `Target ${spec.targetRelative} does not exist yet`
        });
        continue;
      }

      results.push({
        harness: spec.harness,
        linkPath: spec.linkPath,
        targetRelative: spec.targetRelative,
        state: 'ok',
        detail: `-> ${spec.targetRelative}`
      });
    } catch {
      results.push({
        harness: spec.harness,
        linkPath: spec.linkPath,
        targetRelative: spec.targetRelative,
        state: 'missing',
        detail: `Missing symlink (expected -> ${spec.targetRelative})`
      });
    }
  }

  return results;
}

export async function syncHarnessLinks(
  rootDir: string,
  options: { force?: boolean } = {}
): Promise<LinkStatus[]> {
  const statuses = await checkHarnessLinks(rootDir);
  const updated: LinkStatus[] = [];

  for (const status of statuses) {
    if (status.state === 'ok') {
      updated.push(status);
      continue;
    }

    const absLink = path.join(rootDir, status.linkPath);
    const absTarget = path.resolve(path.dirname(absLink), status.targetRelative);
    const spec = getHarnessLinks().find((s) => s.linkPath === status.linkPath)!;

    if (status.state === 'conflict-file' && !options.force) {
      updated.push(status);
      continue;
    }

    if (!(await pathExists(absTarget))) {
      updated.push({
        ...status,
        state: 'broken-target',
        detail: `Cannot link: target ${status.targetRelative} does not exist`
      });
      continue;
    }

    await fs.mkdir(path.dirname(absLink), { recursive: true });
    if (status.state === 'wrong-target' || status.state === 'conflict-file') {
      await fs.rm(absLink, { recursive: true, force: true });
    }

    const linkType = spec.isDir ? 'dir' : 'file';
    await fs.symlink(status.targetRelative, absLink, linkType);
    updated.push({
      ...status,
      state: 'ok',
      detail: `Linked -> ${status.targetRelative}`
    });
  }

  return updated;
}
