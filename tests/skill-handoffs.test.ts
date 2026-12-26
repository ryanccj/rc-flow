import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runTier1, runTier2 } from '../evals/graders.js';
import { runInit } from '../src/commands/init.js';
import { checkHarnessLinks } from '../src/core/harness-links.js';
import { getPackageRoot } from '../src/core/templates.js';

const tmpDirs: string[] = [];

async function makeTempRepo() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-skill-handoffs-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    await fs.rm(d, { recursive: true, force: true });
  }
});

async function readSkill(rootDir: string, skillName: string): Promise<string> {
  return fs.readFile(path.join(rootDir, 'skills', skillName, 'SKILL.md'), 'utf8');
}

describe('in-agent skill handoffs (no CLI script detours)', () => {
  it('routes pre-plan skills directly to /rc-plan without mentioning rc new', async () => {
    const rootDir = await getPackageRoot();

    for (const skill of ['rc-explore', 'rc-research', 'rc-debug', 'rc-tidy']) {
      const content = await readSkill(rootDir, skill);
      expect(content, `${skill} should hand off to /rc-plan`).toContain('/rc-plan');
      expect(content, `${skill} must not prompt rc new`).not.toMatch(/\brc new\b/);
    }
  });

  it('has rc-plan run rc new itself when the change directory is missing', async () => {
    const rootDir = await getPackageRoot();
    const content = await readSkill(rootDir, 'rc-plan');

    expect(content).toContain('rc new <type> <id> <slug> --domain <domain>');
    expect(content).toContain('yourself');
  });

  it('routes rc-gate and rc-apply via /new + /rc-apply without mentioning rc apply', async () => {
    const rootDir = await getPackageRoot();

    for (const skill of ['rc-gate', 'rc-apply']) {
      const content = await readSkill(rootDir, skill);
      expect(content, `${skill} should reference /new`).toContain('/new');
      expect(content, `${skill} should reference /rc-apply`).toContain('/rc-apply');
      expect(content, `${skill} must not prompt rc apply`).not.toMatch(/\brc apply\b/);
    }
  });

  it('keeps templates/AGENTS.md free of rc new and rc apply prompts', async () => {
    const rootDir = await getPackageRoot();
    const agentsMd = await fs.readFile(path.join(rootDir, 'templates', 'AGENTS.md'), 'utf8');

    expect(agentsMd).not.toMatch(/\brc new\b/);
    expect(agentsMd).not.toMatch(/\brc apply\b/);
    expect(agentsMd).toContain('/rc-plan');
  });

  it('keeps README in-agent walkthroughs free of terminal detours while preserving CLI reference', async () => {
    const rootDir = await getPackageRoot();

    const readmes: Array<{
      file: string;
      walkthroughStart: string;
      cheatSheetStart: string;
    }> = [
      {
        file: 'README.md',
        walkthroughStart: '## Using `rc-flow` in Your Agent',
        cheatSheetStart: '<strong>CLI Cheat Sheet</strong>'
      },
      {
        file: 'README_zh.md',
        walkthroughStart: '## 在 Agent 中實際使用',
        cheatSheetStart: '<strong>CLI 指令速查表</strong>'
      }
    ];

    for (const { file, walkthroughStart, cheatSheetStart } of readmes) {
      const content = await fs.readFile(path.join(rootDir, file), 'utf8');
      const wIdx = content.indexOf(walkthroughStart);
      const cIdx = content.indexOf(cheatSheetStart);
      expect(wIdx, `${file} walkthrough heading missing`).toBeGreaterThan(-1);
      expect(cIdx, `${file} CLI cheat sheet heading missing`).toBeGreaterThan(wIdx);

      const walkthrough = content.slice(wIdx, cIdx);
      const cheatSheet = content.slice(cIdx);

      // In-agent walkthrough must not ask the user to leave the agent for CLI scripts
      expect(walkthrough).not.toContain('(terminal) rc new');
      expect(walkthrough).not.toContain('(終端機) rc new');
      expect(walkthrough).not.toContain('(fresh context) rc apply');
      expect(walkthrough).not.toContain('(乾淨 Context) rc apply');
      expect(walkthrough).toContain('/rc-plan');
      expect(walkthrough).toContain('/new');
      expect(walkthrough).toContain('/rc-apply');

      // CLI Cheat Sheet still documents both rc new and rc apply
      expect(cheatSheet).toContain('`rc new <type> <id> <slug>');
      expect(cheatSheet).toContain('`rc apply <change-id>');
    }
  });

  it('installs updated skills via runInit and passes harness link checks', async () => {
    const dir = await makeTempRepo();
    const initRes = await runInit({ rootDir: dir, skills: 'all' });

    expect(initRes.links.every((l) => l.state === 'ok')).toBe(true);

    const installedExplore = await fs.readFile(
      path.join(dir, '.agents', 'skills', 'rc-explore', 'SKILL.md'),
      'utf8'
    );
    const installedGate = await fs.readFile(
      path.join(dir, '.agents', 'skills', 'rc-gate', 'SKILL.md'),
      'utf8'
    );

    expect(installedExplore).toContain('/rc-plan');
    expect(installedExplore).not.toMatch(/\brc new\b/);
    expect(installedGate).toContain('/new');
    expect(installedGate).toContain('/rc-apply');
    expect(installedGate).not.toMatch(/\brc apply\b/);

    const linkStatuses = await checkHarnessLinks(dir);
    expect(linkStatuses.every((s) => s.state === 'ok')).toBe(true);
  });

  it('passes Tier 1 structural/budget checks and Tier 2 trigger routing', async () => {
    const rootDir = await getPackageRoot();

    const tier1 = await runTier1(rootDir);
    expect(tier1.ok).toBe(true);

    const tier2 = await runTier2(rootDir);
    expect(tier2.ok).toBe(true);
    expect(tier2.rank1Pct).toBeGreaterThanOrEqual(90);
    expect(tier2.negativeMisfires).toHaveLength(0);
    expect(tier2.collisions).toHaveLength(0);
    expect(tier2.missingCases).toHaveLength(0);
    expect(tier2.unknownCases).toHaveLength(0);
  });

  it('wires maintainer AGENTS.md and rc-eval pointers to RULE.md and rc-docs', async () => {
    const rootDir = await getPackageRoot();
    const rootAgents = await fs.readFile(path.join(rootDir, 'AGENTS.md'), 'utf8');
    const evalSkill = await readSkill(rootDir, 'rc-eval');
    const ruleDoc = await fs.readFile(path.join(rootDir, 'skills', 'rc-eval', 'RULE.md'), 'utf8');
    const templateAgents = await fs.readFile(path.join(rootDir, 'templates', 'AGENTS.md'), 'utf8');

    expect(rootAgents).toContain('skills/rc-eval/RULE.md');
    expect(rootAgents).toContain('skills/rc-docs/SKILL.md');
    expect(evalSkill).toContain('RULE.md');
    expect(ruleDoc).toContain('Unslop');
    expect(templateAgents).toContain('rc-docs');
  });
});
