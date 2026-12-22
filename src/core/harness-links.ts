import fs from 'node:fs/promises';
import path from 'node:path';
import { pathExists } from './spec-parser.js';
import {
  canonicalizeEntryLocation,
  detectLinkCycleConflict,
  isSameOrDescendantPath,
  isStrictDescendantPath,
  lstatSafe,
  resolvePathTrace
} from './symlink-safety.js';

export interface LinkSpec {
  harness: string;
  linkPath: string;
  targetRelative: string;
  isDir: boolean;
}

export type LinkState =
  | 'ok'
  | 'missing'
  | 'wrong-target'
  | 'conflict-file'
  | 'conflict-cycle'
  | 'broken-target';

export interface LinkStatus {
  harness: string;
  linkPath: string;
  targetRelative: string;
  state: LinkState;
  detail: string;
}

export interface GitignoreWarning {
  code: 'MISSING_RC_FLOW_IGNORE' | 'IGNORED_SHARED_SKILLS' | 'IGNORED_HARNESS_INSTRUCTIONS';
  message: string;
}

export type SkillsParentKind =
  | 'ok'
  | 'legacy-symlink'
  | 'custom-symlink'
  | 'conflict-file'
  | 'conflict-cycle';

export interface SkillsParentInspection {
  kind: SkillsParentKind;
  issue?: LinkStatus;
}

export const STATIC_HARNESS_LINKS: readonly LinkSpec[] = [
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
  const trace = await resolvePathTrace(skillsDir);
  if (trace.hasCycle || !trace.exists || !trace.finalStat?.isDirectory()) return [];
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

/**
 * Inspect `.agents`, `.agents/skills`, `.claude`, and `.claude/skills` to classify:
 * - `conflict-cycle`: reverse/aliased/cyclic directory topology (fail-closed even with `--force`)
 * - `legacy-symlink`: `.claude/skills` symlink pointing directly to `.agents/skills` (safe auto-migration)
 * - `custom-symlink`: non-rc-flow `.claude/skills` symlink (protected unless `--force`)
 * - `conflict-file`: `.claude` or `.claude/skills` exists as a regular file
 * - `ok`: safe for per-skill symlinks and stale link cleanup
 */
export async function inspectSkillsParentTopology(rootDir: string): Promise<SkillsParentInspection> {
  const absRoot = path.resolve(rootDir);
  const rootTrace = await resolvePathTrace(absRoot);
  const canonicalRoot = rootTrace.finalPath;

  const canonicalAgents = path.join(canonicalRoot, '.agents');
  const canonicalAgentsSkills = path.join(canonicalRoot, '.agents', 'skills');
  const canonicalClaude = path.join(canonicalRoot, '.claude');
  const canonicalClaudeSkills = path.join(canonicalRoot, '.claude', 'skills');

  const [agentsTrace, agentsSkillsTrace, claudeStat, claudeTrace, claudeSkillsTrace] =
    await Promise.all([
      resolvePathTrace(canonicalAgents),
      resolvePathTrace(canonicalAgentsSkills),
      lstatSafe(canonicalClaude),
      resolvePathTrace(canonicalClaude),
      resolvePathTrace(canonicalClaudeSkills)
    ]);

  // 1. Detect explicit symlink cycles anywhere in `.agents`, `.agents/skills`, `.claude`, `.claude/skills`
  if (
    agentsTrace.hasCycle ||
    agentsSkillsTrace.hasCycle ||
    claudeTrace.hasCycle ||
    claudeSkillsTrace.hasCycle
  ) {
    return {
      kind: 'conflict-cycle',
      issue: {
        harness: 'Claude Code (skills dir)',
        linkPath: path.join('.claude', 'skills'),
        targetRelative: '(per-skill symlinks)',
        state: 'conflict-cycle',
        detail:
          'Symlink cycle detected in .agents/skills or .claude/skills. Refused to prevent data loss; break the symlink loop manually before running `rc link`.'
      }
    };
  }

  // 2. Detect directory-level reverse or aliasing symlinks:
  //    - `.agents -> .claude` (or both resolving to the same directory)
  //    - `.claude -> .agents` (ancestor symlink aliasing `.agents`)
  //    - `.agents/skills -> ../.claude/skills` (or nested inside / ancestor of `.claude/skills`)
  const agentsAliasesClaude =
    agentsTrace.finalPath === claudeTrace.finalPath ||
    Array.from(agentsTrace.traversedPaths).some((p) => isSameOrDescendantPath(canonicalClaude, p));

  const claudeSymlinkAliasesAgents =
    Boolean(claudeStat?.isSymbolicLink()) &&
    (claudeTrace.finalPath === agentsTrace.finalPath ||
      Array.from(claudeTrace.traversedPaths).some((p) =>
        isSameOrDescendantPath(canonicalAgents, p)
      ));

  const agentsSkillsHitsClaudeSkills =
    Array.from(agentsSkillsTrace.traversedPaths).some((p) =>
      isSameOrDescendantPath(canonicalClaudeSkills, p)
    ) || isStrictDescendantPath(agentsSkillsTrace.finalPath, canonicalClaudeSkills);

  if (agentsAliasesClaude || claudeSymlinkAliasesAgents || agentsSkillsHitsClaudeSkills) {
    return {
      kind: 'conflict-cycle',
      issue: {
        harness: 'Claude Code (skills dir)',
        linkPath: path.join('.claude', 'skills'),
        targetRelative: '(per-skill symlinks)',
        state: 'conflict-cycle',
        detail:
          'Reverse or aliasing skills directory symlink detected between .agents/ and .claude/. Refused to prevent deleting real skill directories or creating symlink loops; separate .agents/skills/ and .claude/skills/ into real directories before running `rc link`.'
      }
    };
  }

  // 3. `.claude` exists as a regular file
  if (claudeStat && !claudeStat.isDirectory() && !claudeStat.isSymbolicLink()) {
    return {
      kind: 'conflict-file',
      issue: {
        harness: 'Claude Code (skills dir)',
        linkPath: '.claude',
        targetRelative: '(directory)',
        state: 'conflict-file',
        detail: '.claude exists as a regular file (expected a directory for .claude/skills/)'
      }
    };
  }

  // 4. Inspect `.claude/skills` itself (when `.claude` exists as a directory or symlink to another dir)
  const claudeSkillsStat = await lstatSafe(canonicalClaudeSkills);
  if (claudeSkillsStat) {
    if (claudeSkillsStat.isSymbolicLink()) {
      const currentTarget = await fs.readlink(canonicalClaudeSkills);
      const directTarget = (
        await canonicalizeEntryLocation(path.resolve(canonicalClaude, currentTarget))
      ).canonicalPath;

      if (directTarget === canonicalAgentsSkills) {
        return {
          kind: 'legacy-symlink',
          issue: {
            harness: 'Claude Code (skills dir)',
            linkPath: path.join('.claude', 'skills'),
            targetRelative: '(per-skill symlinks)',
            state: 'wrong-target',
            detail: `Legacy directory symlink (points to ${currentTarget}); run \`rc link\` to migrate to safe per-skill symlinks`
          }
        };
      }

      return {
        kind: 'custom-symlink',
        issue: {
          harness: 'Claude Code (skills dir)',
          linkPath: path.join('.claude', 'skills'),
          targetRelative: '(per-skill symlinks)',
          state: 'wrong-target',
          detail: `Custom directory symlink (points to ${currentTarget}); use --force to replace with a directory for per-skill symlinks`
        }
      };
    }

    if (!claudeSkillsStat.isDirectory()) {
      return {
        kind: 'conflict-file',
        issue: {
          harness: 'Claude Code (skills dir)',
          linkPath: path.join('.claude', 'skills'),
          targetRelative: '(directory)',
          state: 'conflict-file',
          detail: '.claude/skills exists as a regular file (expected a directory for per-skill symlinks)'
        }
      };
    }
  }

  return { kind: 'ok' };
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
  const claudeDirAbs = path.resolve(rootDir, '.claude');
  const claudeSkillsAbs = path.resolve(rootDir, '.claude', 'skills');
  const agentsSkillsAbs = path.resolve(rootDir, '.agents', 'skills');

  const claudeDirStat = await lstatSafe(claudeDirAbs);
  if (!claudeDirStat || !claudeDirStat.isDirectory() || claudeDirStat.isSymbolicLink()) {
    return [];
  }

  const parentStat = await lstatSafe(claudeSkillsAbs);
  if (!parentStat || !parentStat.isDirectory() || parentStat.isSymbolicLink()) {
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
    if (await lstatSafe(resolvedTarget)) continue;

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
  const parentInspection = await inspectSkillsParentTopology(rootDir);
  const parentIssue = parentInspection.issue;
  const specs = parentIssue ? [...STATIC_HARNESS_LINKS] : await getHarnessLinks(rootDir);

  if (parentIssue) {
    results.push(parentIssue);
  }

  for (const spec of specs) {
    // Avoid false conflict reports inside `.claude/skills/*` while `.claude/skills` has a parent issue
    if (parentIssue && spec.linkPath.startsWith(path.join('.claude', 'skills') + path.sep)) {
      continue;
    }

    const absLink = path.join(rootDir, spec.linkPath);
    const absTarget = path.resolve(path.dirname(absLink), spec.targetRelative);
    const cycleCheck = await detectLinkCycleConflict(rootDir, spec.linkPath, spec.targetRelative);

    if (cycleCheck.isConflict) {
      results.push({
        harness: spec.harness,
        linkPath: spec.linkPath,
        targetRelative: spec.targetRelative,
        state: 'conflict-cycle',
        detail:
          cycleCheck.detail ??
          `Reverse or circular symlink detected for ${spec.linkPath} -> ${spec.targetRelative}`
      });
      continue;
    }

    const stat = await lstatSafe(absLink);
    if (!stat) {
      results.push({
        harness: spec.harness,
        linkPath: spec.linkPath,
        targetRelative: spec.targetRelative,
        state: 'missing',
        detail: `Missing symlink (expected -> ${spec.targetRelative})`
      });
      continue;
    }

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
    const resolvedCurrent = (
      await canonicalizeEntryLocation(path.resolve(path.dirname(absLink), currentTarget))
    ).canonicalPath;
    const expectedTargetCanonical = (await canonicalizeEntryLocation(absTarget)).canonicalPath;

    if (resolvedCurrent !== expectedTargetCanonical) {
      results.push({
        harness: spec.harness,
        linkPath: spec.linkPath,
        targetRelative: spec.targetRelative,
        state: 'wrong-target',
        detail: `Points to ${currentTarget}, expected ${spec.targetRelative}; use --force to replace`
      });
      continue;
    }

    if (!cycleCheck.targetTrace.exists) {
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
  // Migrate `.claude/skills` directory symlink ONLY when safe:
  // - Legacy `.claude/skills -> ../.agents/skills` always auto-migrates safely.
  // - Non-rc-flow custom `.claude/skills` symlinks (e.g. `../team-skills`) require `--force`.
  // - Reverse/cyclic topologies (`conflict-cycle`) and regular files (`conflict-file`) are never touched.
  const parentBefore = await inspectSkillsParentTopology(rootDir);
  if (
    parentBefore.kind === 'legacy-symlink' ||
    (parentBefore.kind === 'custom-symlink' && options.force)
  ) {
    const claudeSkillsAbs = path.join(rootDir, '.claude', 'skills');
    const stat = await lstatSafe(claudeSkillsAbs);
    if (stat?.isSymbolicLink()) {
      await fs.unlink(claudeSkillsAbs);
      await fs.mkdir(claudeSkillsAbs, { recursive: true });
    }
  }

  const parentAfter = await inspectSkillsParentTopology(rootDir);
  const specs = parentAfter.issue ? [...STATIC_HARNESS_LINKS] : await getHarnessLinks(rootDir);
  const managedLinkPaths = new Set(specs.map((s) => s.linkPath));
  const staleByLinkPath = parentAfter.issue
    ? new Map<string, StaleManagedSkillLink>()
    : new Map(
        (await findStaleManagedClaudeSkillLinks(rootDir, managedLinkPaths)).map((s) => [
          s.linkPath,
          s
        ])
      );

  const statuses = await checkHarnessLinks(rootDir);
  const updated: LinkStatus[] = [];

  for (const status of statuses) {
    if (status.state === 'ok' || status.state === 'conflict-cycle') {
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
      // Unresolvable or unforced parent issue (e.g. custom `.claude/skills` symlink without `--force`, regular file, or parent cycle)
      updated.push(status);
      continue;
    }

    if ((status.state === 'conflict-file' || status.state === 'wrong-target') && !options.force) {
      updated.push(status);
      continue;
    }

    const cycleCheck = await detectLinkCycleConflict(rootDir, spec.linkPath, spec.targetRelative);
    if (cycleCheck.isConflict) {
      updated.push({
        ...status,
        state: 'conflict-cycle',
        detail:
          cycleCheck.detail ??
          `Reverse or circular symlink detected for ${spec.linkPath} -> ${spec.targetRelative}`
      });
      continue;
    }

    if (!cycleCheck.targetTrace.exists) {
      updated.push({
        ...status,
        state: 'broken-target',
        detail: `Cannot link: target ${status.targetRelative} does not exist`
      });
      continue;
    }

    const absLink = path.join(rootDir, status.linkPath);
    await fs.mkdir(path.dirname(absLink), { recursive: true });

    const existingStat = await lstatSafe(absLink);
    if (existingStat) {
      if (existingStat.isSymbolicLink()) {
        await fs.unlink(absLink);
      } else {
        if (!options.force) {
          updated.push({
            ...status,
            state: 'conflict-file',
            detail: 'Exists as a regular file/directory (not a symlink); use --force to replace'
          });
          continue;
        }
        await fs.rm(absLink, { recursive: true, force: true });
      }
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
    /^\/?(?:\*\*\/)?\.github(?:\/(?:\*\*?|copilot-instructions.md))?\/?$/.test(l)
  );
  if (ignoredGithubRule && !hasCopilotNegation) {
    warnings.push({
      code: 'IGNORED_HARNESS_INSTRUCTIONS',
      message: `.gitignore rule "${ignoredGithubRule}" ignores .github/copilot-instructions.md — consider un-ignoring .github/copilot-instructions.md so GitHub Copilot shares AGENTS.md via Git.`
    });
  }

  return warnings;
}
