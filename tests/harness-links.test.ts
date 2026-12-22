import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkGitignoreHygiene,
  checkHarnessLinks,
  syncHarnessLinks
} from '../src/core/harness-links.js';

const tmpDirs: string[] = [];

async function makeTempWorkspace() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-links-'));
  tmpDirs.push(dir);
  await fs.writeFile(path.join(dir, 'AGENTS.md'), '# Agents\n', 'utf8');
  await fs.mkdir(path.join(dir, '.agents', 'skills', 'rc-plan'), { recursive: true });
  await fs.writeFile(
    path.join(dir, '.agents', 'skills', 'rc-plan', 'SKILL.md'),
    '---\nname: rc-plan\n---\n',
    'utf8'
  );
  return dir;
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    await fs.rm(d, { recursive: true, force: true });
  }
});

describe('harness-links', () => {
  it('creates per-skill symlinks without touching .claude/settings.local.json or pre-existing custom skills', async () => {
    const dir = await makeTempWorkspace();
    await fs.mkdir(path.join(dir, '.claude', 'skills', 'my-custom-skill'), { recursive: true });
    const settingsPath = path.join(dir, '.claude', 'settings.local.json');
    const customSkillPath = path.join(dir, '.claude', 'skills', 'my-custom-skill', 'SKILL.md');
    await fs.writeFile(settingsPath, '{"keep":true}', 'utf8');
    await fs.writeFile(customSkillPath, '# Custom Skill\n', 'utf8');

    // Even with --force, pre-existing custom skills inside .claude/skills/ must survive intact
    const synced = await syncHarnessLinks(dir, { force: true });
    expect(synced.every((s) => s.state === 'ok')).toBe(true);
    expect(synced.some((s) => s.linkPath === path.join('.claude', 'skills', 'rc-plan'))).toBe(true);

    expect(await fs.readFile(settingsPath, 'utf8')).toBe('{"keep":true}');
    expect(await fs.readFile(customSkillPath, 'utf8')).toBe('# Custom Skill\n');

    // Idempotent check
    const checked = await checkHarnessLinks(dir);
    expect(checked.every((s) => s.state === 'ok')).toBe(true);
  });

  it('migrates legacy .claude/skills directory symlink safely to per-skill symlinks', async () => {
    const dir = await makeTempWorkspace();
    await fs.mkdir(path.join(dir, '.claude'), { recursive: true });
    await fs.symlink(path.join('..', '.agents', 'skills'), path.join(dir, '.claude', 'skills'), 'dir');

    const before = await checkHarnessLinks(dir);
    expect(before.some((s) => s.linkPath === path.join('.claude', 'skills') && s.state === 'wrong-target')).toBe(
      true
    );

    const synced = await syncHarnessLinks(dir);
    expect(synced.every((s) => s.state === 'ok')).toBe(true);

    const parentStat = await fs.lstat(path.join(dir, '.claude', 'skills'));
    expect(parentStat.isDirectory()).toBe(true);
    expect(parentStat.isSymbolicLink()).toBe(false);

    const skillStat = await fs.lstat(path.join(dir, '.claude', 'skills', 'rc-plan'));
    expect(skillStat.isSymbolicLink()).toBe(true);
  });

  it('detects and safely cleans stale managed .claude/skills symlinks without touching custom skills or external symlinks', async () => {
    const dir = await makeTempWorkspace();
    const externalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-ext-skill-'));
    tmpDirs.push(externalDir);
    await fs.writeFile(path.join(externalDir, 'SKILL.md'), '# External Skill\n', 'utf8');

    // Start with a managed skill that will later be renamed/removed
    const oldSkillDir = path.join(dir, '.agents', 'skills', 'rc-overlay-guide');
    await fs.mkdir(oldSkillDir, { recursive: true });
    await fs.writeFile(path.join(oldSkillDir, 'SKILL.md'), '---\nname: rc-overlay-guide\n---\n', 'utf8');

    await syncHarnessLinks(dir);

    // Add custom assets in .claude/ that must NEVER be touched
    const settingsPath = path.join(dir, '.claude', 'settings.local.json');
    await fs.writeFile(settingsPath, '{"custom":true}', 'utf8');

    const customSkillDir = path.join(dir, '.claude', 'skills', 'my-custom-skill');
    await fs.mkdir(customSkillDir, { recursive: true });
    await fs.writeFile(path.join(customSkillDir, 'SKILL.md'), '# Local Custom\n', 'utf8');

    const customFilePath = path.join(dir, '.claude', 'skills', 'README.md');
    await fs.writeFile(customFilePath, '# Custom Notes\n', 'utf8');

    const validExtLink = path.join(dir, '.claude', 'skills', 'ext-valid');
    await fs.symlink(externalDir, validExtLink, 'dir');

    const brokenExtLink = path.join(dir, '.claude', 'skills', 'ext-broken');
    await fs.symlink(path.join(externalDir, 'does-not-exist'), brokenExtLink, 'dir');

    // Simulate skill rename: remove rc-overlay-guide, add rc-verify
    await fs.rm(oldSkillDir, { recursive: true, force: true });
    const newSkillDir = path.join(dir, '.agents', 'skills', 'rc-verify');
    await fs.mkdir(newSkillDir, { recursive: true });
    await fs.writeFile(path.join(newSkillDir, 'SKILL.md'), '---\nname: rc-verify\n---\n', 'utf8');

    // checkHarnessLinks must detect the stale managed symlink as broken-target
    const before = await checkHarnessLinks(dir);
    const staleReport = before.find(
      (s) => s.linkPath === path.join('.claude', 'skills', 'rc-overlay-guide')
    );
    expect(staleReport?.state).toBe('broken-target');
    expect(staleReport?.detail).toContain('.agents/skills/rc-overlay-guide');
    expect(staleReport?.detail).toContain('rc link');

    // Must NOT flag external broken symlink as a managed link issue
    expect(before.some((s) => s.linkPath === path.join('.claude', 'skills', 'ext-broken'))).toBe(
      false
    );

    // syncHarnessLinks must unlink the stale managed symlink and link rc-verify
    const synced = await syncHarnessLinks(dir);
    expect(synced.every((s) => s.state === 'ok')).toBe(true);
    const removedReport = synced.find(
      (s) => s.linkPath === path.join('.claude', 'skills', 'rc-overlay-guide')
    );
    expect(removedReport?.state).toBe('ok');
    expect(removedReport?.detail.toLowerCase()).toContain('removed stale symlink');

    // Stale symlink is actually gone from disk
    await expect(
      fs.lstat(path.join(dir, '.claude', 'skills', 'rc-overlay-guide'))
    ).rejects.toThrow();

    // New rc-verify symlink exists and is valid
    const newLinkStat = await fs.lstat(path.join(dir, '.claude', 'skills', 'rc-verify'));
    expect(newLinkStat.isSymbolicLink()).toBe(true);

    // All custom files, dirs, settings.local.json, and external symlinks survived untouched
    expect(await fs.readFile(settingsPath, 'utf8')).toBe('{"custom":true}');
    expect(await fs.readFile(path.join(customSkillDir, 'SKILL.md'), 'utf8')).toBe('# Local Custom\n');
    expect(await fs.readFile(customFilePath, 'utf8')).toBe('# Custom Notes\n');
    expect((await fs.lstat(validExtLink)).isSymbolicLink()).toBe(true);
    expect((await fs.lstat(brokenExtLink)).isSymbolicLink()).toBe(true);

    // Subsequent checkHarnessLinks passes cleanly with no stale entries
    const after = await checkHarnessLinks(dir);
    expect(after.every((s) => s.state === 'ok')).toBe(true);
    expect(
      after.some((s) => s.linkPath === path.join('.claude', 'skills', 'rc-overlay-guide'))
    ).toBe(false);
  });

  it('refuses to overwrite an existing regular CLAUDE.md without --force', async () => {
    const dir = await makeTempWorkspace();
    await fs.writeFile(path.join(dir, 'CLAUDE.md'), '# Custom Claude\n', 'utf8');

    const first = await syncHarnessLinks(dir, { force: false });
    const claudeStatus = first.find((s) => s.linkPath === 'CLAUDE.md');
    expect(claudeStatus?.state).toBe('conflict-file');

    const forced = await syncHarnessLinks(dir, { force: true });
    expect(forced.every((s) => s.state === 'ok')).toBe(true);
  });

  it('audits .gitignore for missing .rc-flow/ ignore and overly broad .agents/.claude/.github ignores', async () => {
    const dir = await makeTempWorkspace();

    // Missing .gitignore -> warns about .rc-flow/
    const emptyWarnings = await checkGitignoreHygiene(dir);
    expect(emptyWarnings.map((w) => w.code)).toContain('MISSING_RC_FLOW_IGNORE');

    // Blanket ignore of .agents/, .claude/, and .github/ without negation -> warns
    await fs.writeFile(
      path.join(dir, '.gitignore'),
      'node_modules/\n**/.agents/\n.claude/\n.github/\n',
      'utf8'
    );
    const badWarnings = await checkGitignoreHygiene(dir);
    expect(badWarnings.map((w) => w.code)).toContain('MISSING_RC_FLOW_IGNORE');
    expect(badWarnings.filter((w) => w.code === 'IGNORED_SHARED_SKILLS').length).toBe(2);
    expect(badWarnings.filter((w) => w.code === 'IGNORED_HARNESS_INSTRUCTIONS').length).toBe(1);

    // Direct ignore of .github/copilot-instructions.md -> warns
    await fs.writeFile(
      path.join(dir, '.gitignore'),
      '.rc-flow/\n.github/copilot-instructions.md\n',
      'utf8'
    );
    const directCopilotWarnings = await checkGitignoreHygiene(dir);
    expect(directCopilotWarnings.map((w) => w.code)).toEqual(['IGNORED_HARNESS_INSTRUCTIONS']);

    // Selective .github/workflows/ ignore or explicit negation -> no false positive
    await fs.writeFile(
      path.join(dir, '.gitignore'),
      'node_modules/\n.rc-flow/\n.claude/settings.local.json\n.github/workflows/\n',
      'utf8'
    );
    const selectiveWarnings = await checkGitignoreHygiene(dir);
    expect(selectiveWarnings).toEqual([]);

    // Blanket .github/* with explicit copilot-instructions.md negation -> zero warnings
    await fs.writeFile(
      path.join(dir, '.gitignore'),
      'node_modules/\n.rc-flow/\n.claude/settings.local.json\n.github/*\n!.github/copilot-instructions.md\n',
      'utf8'
    );
    const negatedWarnings = await checkGitignoreHygiene(dir);
    expect(negatedWarnings).toEqual([]);
  });

  it('refuses direct reverse file symlink AGENTS.md -> CLAUDE.md even with --force without data loss or ELOOP', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-rev-claude-'));
    tmpDirs.push(dir);

    const claudePath = path.join(dir, 'CLAUDE.md');
    const agentsPath = path.join(dir, 'AGENTS.md');
    await fs.writeFile(claudePath, '# Precious Claude Instructions\n', 'utf8');
    await fs.symlink('CLAUDE.md', agentsPath, 'file');

    const checked = await checkHarnessLinks(dir);
    const checkedClaude = checked.find((s) => s.linkPath === 'CLAUDE.md');
    expect(checkedClaude?.state).toBe('conflict-cycle');
    expect(checkedClaude?.detail).toContain('rm AGENTS.md && mv CLAUDE.md AGENTS.md && rc link');

    const synced = await syncHarnessLinks(dir, { force: false });
    expect(synced.find((s) => s.linkPath === 'CLAUDE.md')?.state).toBe('conflict-cycle');

    const forced = await syncHarnessLinks(dir, { force: true });
    expect(forced.find((s) => s.linkPath === 'CLAUDE.md')?.state).toBe('conflict-cycle');

    // CLAUDE.md remains a real file with original content, and AGENTS.md still resolves without ELOOP
    const claudeStat = await fs.lstat(claudePath);
    expect(claudeStat.isFile()).toBe(true);
    expect(claudeStat.isSymbolicLink()).toBe(false);
    expect(await fs.readFile(claudePath, 'utf8')).toBe('# Precious Claude Instructions\n');
    expect(await fs.readFile(agentsPath, 'utf8')).toBe('# Precious Claude Instructions\n');
  });

  it('refuses direct reverse file symlink AGENTS.md -> .github/copilot-instructions.md even with --force', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-rev-copilot-'));
    tmpDirs.push(dir);

    const copilotRel = path.join('.github', 'copilot-instructions.md');
    const copilotPath = path.join(dir, copilotRel);
    const agentsPath = path.join(dir, 'AGENTS.md');
    await fs.mkdir(path.dirname(copilotPath), { recursive: true });
    await fs.writeFile(copilotPath, '# Precious Copilot Instructions\n', 'utf8');
    await fs.symlink(copilotRel, agentsPath, 'file');

    for (const run of [
      () => checkHarnessLinks(dir),
      () => syncHarnessLinks(dir, { force: false }),
      () => syncHarnessLinks(dir, { force: true })
    ]) {
      const statuses = await run();
      expect(statuses.find((s) => s.linkPath === copilotRel)?.state).toBe('conflict-cycle');
    }

    const stat = await fs.lstat(copilotPath);
    expect(stat.isFile()).toBe(true);
    expect(stat.isSymbolicLink()).toBe(false);
    expect(await fs.readFile(copilotPath, 'utf8')).toBe('# Precious Copilot Instructions\n');
  });

  it('refuses chained symlinks AGENTS.md -> CLAUDE.md -> docs/ai.md with and without --force', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-chain-'));
    tmpDirs.push(dir);

    await fs.mkdir(path.join(dir, 'docs'), { recursive: true });
    const realDoc = path.join(dir, 'docs', 'ai.md');
    await fs.writeFile(realDoc, '# Shared AI Docs\n', 'utf8');
    await fs.symlink(path.join('docs', 'ai.md'), path.join(dir, 'CLAUDE.md'), 'file');
    await fs.symlink('CLAUDE.md', path.join(dir, 'AGENTS.md'), 'file');

    const checked = await checkHarnessLinks(dir);
    expect(checked.find((s) => s.linkPath === 'CLAUDE.md')?.state).toBe('conflict-cycle');

    const synced = await syncHarnessLinks(dir, { force: false });
    expect(synced.find((s) => s.linkPath === 'CLAUDE.md')?.state).toBe('conflict-cycle');

    const forced = await syncHarnessLinks(dir, { force: true });
    expect(forced.find((s) => s.linkPath === 'CLAUDE.md')?.state).toBe('conflict-cycle');

    // Chain and real file remain intact without ELOOP
    expect(await fs.readlink(path.join(dir, 'CLAUDE.md'))).toBe(path.join('docs', 'ai.md'));
    expect(await fs.readFile(path.join(dir, 'AGENTS.md'), 'utf8')).toBe('# Shared AI Docs\n');
    expect(await fs.readFile(realDoc, 'utf8')).toBe('# Shared AI Docs\n');
  });

  it('detects pre-existing ELOOP cycle and dangling reverse symlink as conflict-cycle', async () => {
    // 1. Pre-existing cycle AGENTS.md <-> CLAUDE.md
    const cycleDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-eloop-'));
    tmpDirs.push(cycleDir);
    await fs.symlink('CLAUDE.md', path.join(cycleDir, 'AGENTS.md'), 'file');
    await fs.symlink('AGENTS.md', path.join(cycleDir, 'CLAUDE.md'), 'file');

    const cycleStatuses = await checkHarnessLinks(cycleDir);
    expect(cycleStatuses.find((s) => s.linkPath === 'CLAUDE.md')?.state).toBe('conflict-cycle');
    expect(
      cycleStatuses.find((s) => s.linkPath === path.join('.github', 'copilot-instructions.md'))?.state
    ).toBe('conflict-cycle');

    // 2. Dangling reverse symlink AGENTS.md -> CLAUDE.md (CLAUDE.md does not exist yet)
    const danglingDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-dangling-rev-'));
    tmpDirs.push(danglingDir);
    await fs.symlink('CLAUDE.md', path.join(danglingDir, 'AGENTS.md'), 'file');

    const danglingSync = await syncHarnessLinks(danglingDir, { force: true });
    expect(danglingSync.find((s) => s.linkPath === 'CLAUDE.md')?.state).toBe('conflict-cycle');
    await expect(fs.lstat(path.join(danglingDir, 'CLAUDE.md'))).rejects.toThrow();
  });

  it('refuses directory-level and ancestor reverse skill symlinks (.agents/skills -> ../.claude/skills, .agents -> .claude, .claude -> .agents)', async () => {
    // Case A: .agents/skills -> ../.claude/skills
    const dirA = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-rev-skills-a-'));
    tmpDirs.push(dirA);
    await fs.writeFile(path.join(dirA, 'AGENTS.md'), '# Agents\n', 'utf8');
    await fs.mkdir(path.join(dirA, '.claude', 'skills', 'custom-a'), { recursive: true });
    await fs.writeFile(path.join(dirA, '.claude', 'skills', 'custom-a', 'SKILL.md'), '# Custom A\n', 'utf8');
    await fs.mkdir(path.join(dirA, '.agents'), { recursive: true });
    await fs.symlink(path.join('..', '.claude', 'skills'), path.join(dirA, '.agents', 'skills'), 'dir');

    const forcedA = await syncHarnessLinks(dirA, { force: true });
    expect(
      forcedA.some((s) => s.linkPath === path.join('.claude', 'skills') && s.state === 'conflict-cycle')
    ).toBe(true);
    expect(await fs.readFile(path.join(dirA, '.claude', 'skills', 'custom-a', 'SKILL.md'), 'utf8')).toBe(
      '# Custom A\n'
    );

    // Case B: .agents -> .claude
    const dirB = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-rev-skills-b-'));
    tmpDirs.push(dirB);
    await fs.writeFile(path.join(dirB, 'AGENTS.md'), '# Agents\n', 'utf8');
    await fs.mkdir(path.join(dirB, '.claude', 'skills', 'custom-b'), { recursive: true });
    await fs.writeFile(path.join(dirB, '.claude', 'skills', 'custom-b', 'SKILL.md'), '# Custom B\n', 'utf8');
    await fs.symlink('.claude', path.join(dirB, '.agents'), 'dir');

    const forcedB = await syncHarnessLinks(dirB, { force: true });
    expect(
      forcedB.some((s) => s.linkPath === path.join('.claude', 'skills') && s.state === 'conflict-cycle')
    ).toBe(true);
    expect(await fs.readFile(path.join(dirB, '.claude', 'skills', 'custom-b', 'SKILL.md'), 'utf8')).toBe(
      '# Custom B\n'
    );

    // Case C: .claude -> .agents
    const dirC = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-rev-skills-c-'));
    tmpDirs.push(dirC);
    await fs.writeFile(path.join(dirC, 'AGENTS.md'), '# Agents\n', 'utf8');
    await fs.mkdir(path.join(dirC, '.agents', 'skills', 'rc-plan'), { recursive: true });
    await fs.writeFile(path.join(dirC, '.agents', 'skills', 'rc-plan', 'SKILL.md'), '# Plan\n', 'utf8');
    await fs.symlink('.agents', path.join(dirC, '.claude'), 'dir');

    const forcedC = await syncHarnessLinks(dirC, { force: true });
    expect(
      forcedC.some((s) => s.linkPath === path.join('.claude', 'skills') && s.state === 'conflict-cycle')
    ).toBe(true);
    expect(await fs.readFile(path.join(dirC, '.agents', 'skills', 'rc-plan', 'SKILL.md'), 'utf8')).toBe(
      '# Plan\n'
    );
  });

  it('refuses per-skill reverse symlink .agents/skills/<name> -> ../../.claude/skills/<name> even with --force', async () => {
    const dir = await makeTempWorkspace();
    const customClaudeSkill = path.join(dir, '.claude', 'skills', 'team-custom');
    await fs.mkdir(customClaudeSkill, { recursive: true });
    await fs.writeFile(path.join(customClaudeSkill, 'SKILL.md'), '# Team Custom\n', 'utf8');
    await fs.symlink(
      path.join('..', '..', '.claude', 'skills', 'team-custom'),
      path.join(dir, '.agents', 'skills', 'team-custom'),
      'dir'
    );

    const forced = await syncHarnessLinks(dir, { force: true });
    expect(
      forced.find((s) => s.linkPath === path.join('.claude', 'skills', 'team-custom'))?.state
    ).toBe('conflict-cycle');
    expect(forced.find((s) => s.linkPath === path.join('.claude', 'skills', 'rc-plan'))?.state).toBe(
      'ok'
    );

    // Real custom skill directory must survive untouched
    const customStat = await fs.lstat(customClaudeSkill);
    expect(customStat.isDirectory()).toBe(true);
    expect(customStat.isSymbolicLink()).toBe(false);
    expect(await fs.readFile(path.join(customClaudeSkill, 'SKILL.md'), 'utf8')).toBe('# Team Custom\n');
  });

  it('protects non-rc-flow .claude/skills symlinks and user-defined wrong-target symlinks unless --force is passed', async () => {
    const dir = await makeTempWorkspace();
    const teamSkillsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-team-skills-'));
    tmpDirs.push(teamSkillsDir);
    await fs.writeFile(path.join(teamSkillsDir, 'NOTE.md'), '# Team Skills\n', 'utf8');

    const docsAi = path.join(dir, 'docs', 'ai.md');
    await fs.mkdir(path.dirname(docsAi), { recursive: true });
    await fs.writeFile(docsAi, '# Custom AI\n', 'utf8');

    // Non-rc-flow .claude/skills symlink + user-defined CLAUDE.md wrong-target symlink
    await fs.mkdir(path.join(dir, '.claude'), { recursive: true });
    const claudeSkillsPath = path.join(dir, '.claude', 'skills');
    await fs.symlink(teamSkillsDir, claudeSkillsPath, 'dir');
    await fs.symlink(path.join('docs', 'ai.md'), path.join(dir, 'CLAUDE.md'), 'file');

    // Without --force, neither symlink is unlinked or overwritten
    const noForce = await syncHarnessLinks(dir, { force: false });
    expect(noForce.find((s) => s.linkPath === path.join('.claude', 'skills'))?.state).toBe(
      'wrong-target'
    );
    expect(noForce.find((s) => s.linkPath === 'CLAUDE.md')?.state).toBe('wrong-target');
    expect((await fs.lstat(claudeSkillsPath)).isSymbolicLink()).toBe(true);
    expect(await fs.readlink(claudeSkillsPath)).toBe(teamSkillsDir);
    expect(await fs.readlink(path.join(dir, 'CLAUDE.md'))).toBe(path.join('docs', 'ai.md'));

    // With --force, symlinks are safely unlinked and replaced without harming external targets
    const withForce = await syncHarnessLinks(dir, { force: true });
    expect(withForce.every((s) => s.state === 'ok')).toBe(true);
    expect((await fs.lstat(claudeSkillsPath)).isDirectory()).toBe(true);
    expect((await fs.lstat(claudeSkillsPath)).isSymbolicLink()).toBe(false);
    expect(await fs.readFile(path.join(teamSkillsDir, 'NOTE.md'), 'utf8')).toBe('# Team Skills\n');
    expect(await fs.readFile(docsAi, 'utf8')).toBe('# Custom AI\n');
  });
});
