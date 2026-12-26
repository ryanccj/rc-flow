import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../src/cli/index.js';
import { runEval } from '../src/commands/eval.js';
import { runInit } from '../src/commands/init.js';
import { evaluateTier1, evaluateTier2 } from '../src/core/skill-eval.js';

const tmpDirs: string[] = [];

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-skill-eval-'));
  tmpDirs.push(dir);
  return dir;
}

async function writeSkill(
  rootDir: string,
  skillsDir: string,
  name: string,
  content: string
): Promise<void> {
  const dir = path.join(rootDir, skillsDir, name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'SKILL.md'), content, 'utf8');
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('rc eval & shared skill-eval core', () => {
  it('evaluates default .agents/skills/ out of the box after rc init --skills all', async () => {
    const dir = await makeTempDir();
    await runInit({ rootDir: dir, skills: 'all' });

    const report = await runEval({ rootDir: dir });
    expect(report.ok).toBe(true);
    expect(report.skillsDir).toBe('.agents/skills');
    expect(report.tier1?.skillsChecked).toBe(14);
    expect(report.tier1?.ok).toBe(true);
    expect(report.tier1?.results.flatMap((r) => r.warnings)).toEqual([]);
    expect(report.tier2?.skillsChecked).toBe(14);
    expect(report.tier2?.triggersEvaluated).toBe(false);
    expect(report.tier2?.collisions).toEqual([]);
    expect(report.tier2?.ok).toBe(true);
  });

  it('allows bilingual CJK skills by default (even under --strict) and enforces English-only when --english-only is enabled', async () => {
    const dir = await makeTempDir();
    await writeSkill(
      dir,
      '.agents/skills',
      'k8s-verify',
      [
        '---',
        'name: k8s-verify',
        'description: "Verify Kubernetes rollout health and staging pods for 內部叢集 deployment checks."',
        '---',
        '',
        '# k8s-verify',
        '',
        'Check 正式環境與預備環境 pod readiness before promoting a release.'
      ].join('\n') + '\n'
    );

    const defaultReport = await runEval({ rootDir: dir, strict: true });
    expect(defaultReport.ok).toBe(true);
    expect(defaultReport.tier1?.results[0]?.errors).toEqual([]);
    expect(defaultReport.tier1?.results[0]?.warnings).toEqual([]);

    const englishOnlyReport = await runEval({ rootDir: dir, englishOnly: true });
    expect(englishOnlyReport.ok).toBe(false);
    expect(englishOnlyReport.tier1?.results[0]?.errors.join(' ')).toContain('CJK');
  });

  it('supports custom --skills-dir, --max-lines, --max-tokens, and --strict warning escalation', async () => {
    const dir = await makeTempDir();
    await writeSkill(
      dir,
      'custom-skills',
      'sloppy-skill',
      [
        '---',
        'name: sloppy-skill',
        'description: "Audit deployment pipelines and validate production release artifacts."',
        '---',
        '',
        '# sloppy-skill',
        '',
        'In order to leverage seamless tooling, inspect logs first.'
      ].join('\n') + '\n'
    );

    const nonStrict = await runEval({
      rootDir: dir,
      skillsDir: 'custom-skills',
      strict: false
    });
    expect(nonStrict.ok).toBe(true);
    expect(nonStrict.tier1?.results[0]?.warnings.length).toBe(1);
    expect(nonStrict.tier1?.results[0]?.warnings[0]).toContain('AI-slop prose detected');

    const strict = await runEval({
      rootDir: dir,
      skillsDir: 'custom-skills',
      strict: true
    });
    expect(strict.ok).toBe(false);

    const tightBudget = await evaluateTier1({
      rootDir: dir,
      skillsDir: 'custom-skills',
      maxLines: 5,
      maxTokens: 20
    });
    expect(tightBudget.ok).toBe(false);
    expect(tightBudget.results[0]?.errors.some((e) => e.includes('Line count'))).toBe(true);
    expect(tightBudget.results[0]?.errors.some((e) => e.includes('Estimated tokens'))).toBe(true);
  });

  it('silently skips gitignored WIP skills under .agents/skills/ to match rc lint', async () => {
    const dir = await makeTempDir();
    execFileSync('git', ['init'], { cwd: dir, stdio: 'pipe' });
    await fs.writeFile(path.join(dir, '.gitignore'), '.agents/skills/local-wip/\n', 'utf8');

    await writeSkill(
      dir,
      '.agents/skills',
      'valid-skill',
      '---\nname: valid-skill\ndescription: "Verify database schema migrations cleanly."\n---\n# valid-skill\n'
    );
    await writeSkill(
      dir,
      '.agents/skills',
      'local-wip',
      '# Draft skill missing YAML frontmatter\n'
    );

    const report = await runEval({ rootDir: dir });
    expect(report.ok).toBe(true);
    expect(report.tier1?.skillsChecked).toBe(1);
    expect(report.tier2?.skillsChecked).toBe(1);
  });

  it('detects pairwise description collisions without any triggers file', async () => {
    const dir = await makeTempDir();
    await writeSkill(
      dir,
      '.agents/skills',
      'k8s-rollout-a',
      '---\nname: k8s-rollout-a\ndescription: "Verify Kubernetes deployment rollout health, pod logs, and cluster readiness probes."\n---\n# A\n'
    );
    await writeSkill(
      dir,
      '.agents/skills',
      'k8s-rollout-b',
      '---\nname: k8s-rollout-b\ndescription: "Verify Kubernetes deployment rollout health, pod logs, and cluster readiness probes."\n---\n# B\n'
    );

    const report = await evaluateTier2({ rootDir: dir });
    expect(report.ok).toBe(false);
    expect(report.triggersEvaluated).toBe(false);
    expect(report.collisions.length).toBe(1);
    expect(report.collisions[0]?.skillA).toBe('k8s-rollout-a');
    expect(report.collisions[0]?.skillB).toBe('k8s-rollout-b');
  });

  it('supports optional --triggers with partial coverage by default, opt-in --require-full-coverage, and threshold overrides', async () => {
    const dir = await makeTempDir();
    await writeSkill(
      dir,
      '.agents/skills',
      'k8s-verify',
      '---\nname: k8s-verify\ndescription: "Verify Kubernetes deployment rollouts, pod logs, and cluster health probes."\n---\n# k8s-verify\n'
    );
    await writeSkill(
      dir,
      '.agents/skills',
      'db-migrate',
      '---\nname: db-migrate\ndescription: "Check PostgreSQL schema migrations, rollback scripts, and lock timeouts."\n---\n# db-migrate\n'
    );

    const triggersPath = path.join(dir, 'triggers.json');
    await fs.writeFile(
      triggersPath,
      JSON.stringify({
        minRank1Pct: 100,
        maxCollisionScore: 0.72,
        cases: [
          {
            skill: 'k8s-verify',
            positive: ['verify kubernetes deployment rollout pod logs'],
            negative: ['check postgresql schema migration rollback']
          }
        ]
      }),
      'utf8'
    );

    // Partial coverage succeeds by default while reporting missingCases
    const partial = await evaluateTier2({
      rootDir: dir,
      triggersFile: 'triggers.json',
      requireFullCoverage: false
    });
    expect(partial.ok).toBe(true);
    expect(partial.triggersEvaluated).toBe(true);
    expect(partial.rank1Pct).toBe(100);
    expect(partial.missingCases).toEqual(['db-migrate']);
    expect(partial.unknownCases).toEqual([]);

    // Full coverage fails when db-migrate lacks a case
    const full = await evaluateTier2({
      rootDir: dir,
      triggersFile: 'triggers.json',
      requireFullCoverage: true
    });
    expect(full.ok).toBe(false);
    expect(full.missingCases).toEqual(['db-migrate']);

    // Unknown case in triggers file always fails
    await fs.writeFile(
      triggersPath,
      JSON.stringify({
        cases: [
          {
            skill: 'k8s-verify',
            positive: ['verify kubernetes deployment rollout pod logs'],
            negative: []
          },
          {
            skill: 'typo-skill',
            positive: [],
            negative: []
          }
        ]
      }),
      'utf8'
    );
    const unknown = await evaluateTier2({
      rootDir: dir,
      triggersFile: 'triggers.json',
      requireFullCoverage: false
    });
    expect(unknown.ok).toBe(false);
    expect(unknown.unknownCases).toEqual(['typo-skill']);

    // Threshold override & Zod validation on malformed triggers file
    await fs.writeFile(triggersPath, JSON.stringify({ cases: [] }), 'utf8');
    await expect(
      evaluateTier2({ rootDir: dir, triggersFile: 'triggers.json' })
    ).rejects.toThrow(/Invalid triggers file/);
  });

  it('runs rc eval via CLI with --json, --tier1/--tier2 selection, and sets exitCode 1 when no skills exist', async () => {
    const dir = await makeTempDir();
    await runInit({ rootDir: dir, skills: 'all' });

    const logs: string[] = [];
    const origLog = console.log;
    const prevExit = process.exitCode;
    console.log = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    try {
      process.exitCode = undefined;
      await runCli(['node', 'rc', 'eval', '-d', dir, '--tier1', '--json']);
      expect(process.exitCode).toBeUndefined();
      const parsed = JSON.parse(logs.join('\n')) as {
        ok: boolean;
        tier1?: { skillsChecked: number };
        tier2?: unknown;
      };
      expect(parsed.ok).toBe(true);
      expect(parsed.tier1?.skillsChecked).toBe(14);
      expect(parsed.tier2).toBeUndefined();

      // Empty workspace with missing .agents/skills must fail cleanly with exitCode 1
      const emptyDir = await makeTempDir();
      logs.length = 0;
      process.exitCode = undefined;
      await runCli(['node', 'rc', 'eval', '-d', emptyDir, '--tier2']);
      expect(process.exitCode).toBe(1);
      expect(logs.join('\n')).toContain('No valid SKILL.md files found');
    } finally {
      console.log = origLog;
      process.exitCode = prevExit;
    }

    await expect(
      runEval({ rootDir: dir, maxCollisionScore: 1.5 })
    ).rejects.toThrow(/maxCollisionScore/);
  });
});
