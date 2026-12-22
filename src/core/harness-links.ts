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

export interface GitignoreWarning {
  code: 'MISSING_RC_FLOW_IGNORE' | 'IGNORED_SHARED_SKILLS' | 'IGNORED_HARNESS_INSTRUCTIONS';
  message: string;
}

const STATIC_HARNESS_LINKS: LinkSpec[] = [
  {
    harness: 'Claude Code (instructions)',
    linkPath: 'CLAUDE.md',
    targetRelative: 'AGENTS.md',
    isDir: false
  },
  {
    harness: 'GitHub Copilot (instructions)',
    linkPath: path.join('.github', 'copilot-instructions.md'),
    targetRelative: path.join('..', 'AGENTS.md'),
    isDir: false
  }
];

async function listManagedSkillNames(rootDir: string): Promise<string[]> {
  const skillsDir = path.join(rootDir, '.agents', 'skills');
  if (!(await pathExists(skillsDir))) return [];
  const entries = await fs.readdir(skillsDir, { withFileTypes: true });
  return entries
    .filter((e) => e.isDirectory() || e.isSymbolicLink())
    .map((e) => e.name)
    .sort();
}

/**
 * Granular cross-harness symlinks:
 * - Single source of truth: AGENTS.md and .agents/skills/
 * - Claude Code: CLAUDE.md -> AGENTS.md, and per-skill symlinks
 *   .claude/skills/<name> -> ../../.agents/skills/<name>
 *   (NEVER symlinks or deletes the entire .claude/ or .claude/skills/ directory,
 *   so settings.local.json, hooks, and pre-existing custom skills stay safe)
 * - GitHub Copilot: .github/copilot-instructions.md -> ../AGENTS.md
 * - Codex & Antigravity: read AGENTS.md and .agents/skills/ natively
 */
export async function getHarnessLinks(rootDir: string): Promise<LinkSpec[]> {
  const skillNames = await listManagedSkillNames(rootDir);
  const perSkillLinks: LinkSpec[] = skillNames.map((name) => ({
    harness: `Claude Code (skill: ${name})`,
    linkPath: path.join('.claude', 'skills', name),
    targetRelative: path.join('..', '..', '.agents', 'skills', name),
    isDir: true
  }));
  return [...STATIC_HARNESS_LINKS, ...perSkillLinks];
}

async function inspectClaudeSkillsParent(rootDir: string): Promise<LinkStatus | undefined> {
  const claudeSkillsAbs = path.join(rootDir, '.claude', 'skills');
  try {
    const stat = await fs.lstat(claudeSkillsAbs);
    if (stat.isSymbolicLink()) {
      const currentTarget = await fs.readlink(claudeSkillsAbs);
      return {
        harness: 'Claude Code (skills dir)',
        linkPath: path.join('.claude', 'skills'),
        targetRelative: '(per-skill symlinks)',
        state: 'wrong-target',
        detail: `Legacy directory symlink (points to ${currentTarget}); run \`rc link\` to migrate to safe per-skill symlinks`
      };
    }
    if (!stat.isDirectory()) {
      return {
        harness: 'Claude Code (skills dir)',
        linkPath: path.join('.claude', 'skills'),
        targetRelative: '(directory)',
        state: 'conflict-file',
        detail: '.claude/skills exists as a regular file (expected a directory for per-skill symlinks)'
      };
    }
  } catch {
    // Missing directory is fine; syncHarnessLinks will create it on demand.
  }
  return undefined;
}

interface StaleManagedSkillLink {
  entryName: string;
  targetSkillName: string;
  linkPath: string;
  absLink: string;
  currentTarget: string;
}

async function findStaleManagedClaudeSkillLinks(
  rootDir: string,
  managedLinkPaths: Set<string>
): Promise<StaleManagedSkillLink[]> {
  const claudeSkillsAbs = path.resolve(rootDir, '.claude', 'skills');
  const agentsSkillsAbs = path.resolve(rootDir, '.agents', 'skills');

  try {
    const parentStat = await fs.lstat(claudeSkillsAbs);
    if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) {
      return [];
    }
  } catch {
    return [];
  }

  const entries = (await fs.readdir(claudeSkillsAbs, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const stale: StaleManagedSkillLink[] = [];

  for (const entry of entries) {
    if (!entry.isSymbolicLink()) continue;

    const linkPath = path.join('.claude', 'skills', entry.name);
    if (managedLinkPaths.has(linkPath)) continue;

    const absLink = path.join(claudeSkillsAbs, entry.name);
    let currentTarget: string;
    try {
      currentTarget = await fs.readlink(absLink);
    } catch {
      continue;
    }

    const resolvedTarget = path.resolve(claudeSkillsAbs, currentTarget);
    const relFromAgentsSkills = path.relative(agentsSkillsAbs, resolvedTarget);
    const isManagedTarget =
      relFromAgentsSkills.length > 0 &&
      !relFromAgentsSkills.startsWith('..') &&
      !path.isAbsolute(relFromAgentsSkills) &&
      !relFromAgentsSkills.includes(path.sep);

    if (!isManagedTarget) continue;
    if (await pathExists(resolvedTarget)) continue;

    stale.push({
      entryName: entry.name,
      targetSkillName: relFromAgentsSkills,
      linkPath,
      absLink,
      currentTarget
    });
  }

  return stale;
}

export async function checkHarnessLinks(rootDir: string): Promise<LinkStatus[]> {
  const results: LinkStatus[] = [];
  const specs = await getHarnessLinks(rootDir);
  const parentIssue = await inspectClaudeSkillsParent(rootDir);

  if (parentIssue) {
    results.push(parentIssue);
  }

  for (const spec of specs) {
    // Avoid false conflict reports inside `.claude/skills/*` while `.claude/skills` itself is a legacy symlink or file
    if (parentIssue && spec.linkPath.startsWith(path.join('.claude', 'skills') + path.sep)) {
      continue;
    }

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

  if (!parentIssue) {
    const managedLinkPaths = new Set(specs.map((s) => s.linkPath));
    const staleLinks = await findStaleManagedClaudeSkillLinks(rootDir, managedLinkPaths);
    for (const stale of staleLinks) {
      results.push({
        harness: `Claude Code (skill: ${stale.entryName})`,
        linkPath: stale.linkPath,
        targetRelative: stale.currentTarget,
        state: 'broken-target',
        detail: `Stale symlink to removed .agents/skills/${stale.targetSkillName}; run \`rc link\` to clean up`
      });
    }
  }

  return results;
}

export async function syncHarnessLinks(
  rootDir: string,
  options: { force?: boolean } = {}
): Promise<LinkStatus[]> {
  // Safely migrate a legacy `.claude/skills` directory symlink to a real directory
  // (only unlinks the symlink itself; never touches `.agents/skills/` or custom files).
  const claudeSkillsAbs = path.join(rootDir, '.claude', 'skills');
  try {
    const stat = await fs.lstat(claudeSkillsAbs);
    if (stat.isSymbolicLink()) {
      await fs.unlink(claudeSkillsAbs);
      await fs.mkdir(claudeSkillsAbs, { recursive: true });
    }
  } catch {
    // Not present yet
  }

  const specs = await getHarnessLinks(rootDir);
  const managedLinkPaths = new Set(specs.map((s) => s.linkPath));
  const staleByLinkPath = new Map(
    (await findStaleManagedClaudeSkillLinks(rootDir, managedLinkPaths)).map((s) => [s.linkPath, s])
  );
  const statuses = await checkHarnessLinks(rootDir);
  const updated: LinkStatus[] = [];

  for (const status of statuses) {
    if (status.state === 'ok') {
      updated.push(status);
      continue;
    }

    const stale = staleByLinkPath.get(status.linkPath);
    if (stale) {
      await fs.unlink(stale.absLink);
      updated.push({
        ...status,
        state: 'ok',
        detail: `Removed stale symlink (removed .agents/skills/${stale.targetSkillName})`
      });
      continue;
    }

    const spec = specs.find((s) => s.linkPath === status.linkPath);
    if (!spec) {
      // Unresolvable parent conflict (e.g. `.claude/skills` is a regular file)
      updated.push(status);
      continue;
    }

    const absLink = path.join(rootDir, status.linkPath);
    const absTarget = path.resolve(path.dirname(absLink), status.targetRelative);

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

/**
 * Audit `.gitignore` (non-destructively) for common rc-flow hazards:
 * 1. Missing `.rc-flow/` ignore rule (local telemetry.jsonl & apply-bundles/ may get committed).
 * 2. Blanket ignore of `.agents/` or `.claude/skills/` (prevents sharing skills via Git).
 * 3. Ignoring `.github/` or `.github/copilot-instructions.md` (prevents sharing Copilot instructions via Git).
 */
export async function checkGitignoreHygiene(rootDir: string): Promise<GitignoreWarning[]> {
  const warnings: GitignoreWarning[] = [];
  const gitignorePath = path.join(rootDir, '.gitignore');

  let lines: string[] = [];
  if (await pathExists(gitignorePath)) {
    const raw = await fs.readFile(gitignorePath, 'utf8');
    lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));
  }

  const ignoresRcFlow = lines.some((l) => /^\/?(?:\*\*\/)?\.rc-flow(?:\/\*?\*?|\/)?$/.test(l));
  if (!ignoresRcFlow) {
    warnings.push({
      code: 'MISSING_RC_FLOW_IGNORE',
      message:
        'Add `.rc-flow/` to `.gitignore` so local telemetry.jsonl and apply-bundles/ are not committed.'
    });
  }

  const hasAgentsNegation = lines.some((l) => /^!.*(?:\.agents\/|\.agents$)/.test(l));
  const ignoredAgentsRule = lines.find((l) => /^\/?(?:\*\*\/)?\.agents(?:\/\*?\*?|\/)?$/.test(l));
  if (ignoredAgentsRule && !hasAgentsNegation) {
    warnings.push({
      code: 'IGNORED_SHARED_SKILLS',
      message: `.gitignore rule "${ignoredAgentsRule}" ignores shared .agents/skills/ — consider un-ignoring .agents/skills/.`
    });
  }

  const hasClaudeSkillsNegation = lines.some((l) => /^!.*\.claude\/skills/.test(l));
  const ignoredClaudeRule = lines.find((l) =>
    /^\/?(?:\*\*\/)?\.claude(?:\/skills)?(?:\/\*?\*?|\/)?$/.test(l)
  );
  if (ignoredClaudeRule && !hasClaudeSkillsNegation) {
    warnings.push({
      code: 'IGNORED_SHARED_SKILLS',
      message: `.gitignore rule "${ignoredClaudeRule}" ignores .claude/skills/ — consider un-ignoring .claude/skills/ while keeping .claude/settings.local.json ignored.`
    });
  }

  const hasCopilotNegation = lines.some((l) =>
    /^!.*(?:\.github\/copilot-instructions\.md|\.github\/?)$/.test(l)
  );
  const ignoredGithubRule = lines.find((l) =>
    /^\/?(?:\*\*\/)?\.github(?:\/(?:\*\*?|copilot-instructions\.md))?\/?$/.test(l)
  );
  if (ignoredGithubRule && !hasCopilotNegation) {
    warnings.push({
      code: 'IGNORED_HARNESS_INSTRUCTIONS',
      message: `.gitignore rule "${ignoredGithubRule}" ignores .github/copilot-instructions.md — consider un-ignoring .github/copilot-instructions.md so GitHub Copilot shares AGENTS.md via Git.`
    });
  }

  return warnings;
}
