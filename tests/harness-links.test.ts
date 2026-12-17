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
