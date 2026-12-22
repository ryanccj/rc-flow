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
});
