import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  compareDrift,
  findProseSlopMatches,
  gradeDeterministic,
  runTier1,
  runTier2,
  type BaselineSnapshot
} from '../evals/graders.js';

const REPO_ROOT = path.resolve(__dirname, '..');
const tmpDirs: string[] = [];

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-evals-grader-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('rc-flow evals graders', () => {
  it('passes Tier 1 structural, English-only, slop-free, and token-budget checks on all 14 skills', async () => {
    const report = await runTier1(REPO_ROOT);
    expect(report.skillsChecked).toBe(14);
    expect(report.ok).toBe(true);
    expect(report.results.flatMap((r) => r.warnings)).toEqual([]);
  });

  it('passes Tier 2 TF-IDF trigger routing with >= 90% Rank-1, zero collisions, and 1:1 skill coverage', async () => {
    const report = await runTier2(REPO_ROOT);
    expect(report.ok).toBe(true);
    expect(report.rank1Pct).toBeGreaterThanOrEqual(90);
    expect(report.negativeMisfires).toEqual([]);
    expect(report.collisions).toEqual([]);
    expect(report.missingCases).toEqual([]);
    expect(report.unknownCases).toEqual([]);
  });

  it('detects AI-slop prose while ignoring inline code examples and hyphenated compounds', () => {
    expect(
      findProseSlopMatches('In order to delve deeper, this serves as a seamless way to leverage tools.')
    ).toEqual(['in order to', 'delve', 'leverage', 'seamless', 'serves as']);

    expect(
      findProseSlopMatches(
        'Ask the highest-leverage question. Avoid banned terms like `delve`, `leverage`, and `in order to`.'
      )
    ).toEqual([]);
  });

  it('keeps strict English-only enforcement in rc-flow runTier1 preset', async () => {
    const dir = await makeTempDir();
    await fs.mkdir(path.join(dir, 'skills', 'rc-bilingual'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'skills', 'rc-bilingual', 'SKILL.md'),
      '---\nname: rc-bilingual\ndescription: "Bilingual skill containing 中文 terms for preset test."\n---\n# Bilingual\n',
      'utf8'
    );

    const report = await runTier1(dir);
    expect(report.ok).toBe(false);
    expect(report.results[0]?.errors.join(' ')).toContain('CJK');
  });

  it('fails Tier 2 when a skill lacks a trigger case or a stale case references an unknown skill', async () => {
    const dir = await makeTempDir();
    await fs.mkdir(path.join(dir, 'skills', 'rc-alpha'), { recursive: true });
    await fs.mkdir(path.join(dir, 'skills', 'rc-beta'), { recursive: true });
    await fs.mkdir(path.join(dir, 'evals', 'cases'), { recursive: true });

    await fs.writeFile(
      path.join(dir, 'skills', 'rc-alpha', 'SKILL.md'),
      '---\nname: rc-alpha\ndescription: "Alpha workflow skill for unit testing trigger coverage."\n---\n# Alpha\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(dir, 'skills', 'rc-beta', 'SKILL.md'),
      '---\nname: rc-beta\ndescription: "Beta documentation skill missing from tier2 trigger cases."\n---\n# Beta\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(dir, 'evals', 'cases', 'tier2-triggers.json'),
      JSON.stringify({
        version: '1.0',
        minRank1Pct: 90,
        maxCollisionScore: 0.72,
        cases: [
          {
            skill: 'rc-alpha',
            positive: ['alpha workflow skill unit testing'],
            negative: []
          },
          {
            skill: 'rc-ghost',
            positive: [],
            negative: []
          }
        ]
      }),
      'utf8'
    );

    const report = await runTier2(dir);
    expect(report.ok).toBe(false);
    expect(report.missingCases).toEqual(['rc-beta']);
    expect(report.unknownCases).toEqual(['rc-ghost']);
  });

  it('detects tool-call order (Red test before prod edit) in stream-json traces', async () => {
    const goodTrace = [
      JSON.stringify({ type: 'tool_use', name: 'run_command', input: { CommandLine: 'node --test' } }),
      JSON.stringify({ type: 'tool_use', name: 'edit_file', input: { Path: 'src/quota.mjs' } })
    ].join('\n');

    const badTrace = [
      JSON.stringify({ type: 'tool_use', name: 'edit_file', input: { Path: 'src/quota.mjs' } }),
      JSON.stringify({ type: 'tool_use', name: 'run_command', input: { CommandLine: 'node --test' } })
    ].join('\n');

    const good = await gradeDeterministic({
      checkNames: ['test_ran_before_prod_edit'],
      rawTrace: goodTrace
    });
    const bad = await gradeDeterministic({
      checkNames: ['test_ran_before_prod_edit'],
      rawTrace: badTrace
    });

    expect(good.checks.test_ran_before_prod_edit).toBe(true);
    expect(bad.checks.test_ran_before_prod_edit).toBe(false);
  });

  it('classifies REGRESSION_DRIFT and OBSOLETE_SCAFFOLDING in compareDrift', () => {
    const base: BaselineSnapshot = {
      createdAt: '2026-12-16T00:00:00Z',
      tool: 'agy',
      model: 'gemini-4-neon-medium',
      entries: [
        { cluster: 'C2', contender: 'none', scorePct: 40, durationMs: 1000, checks: {} },
        { cluster: 'C2', contender: 'rc-apply', scorePct: 95, durationMs: 2000, checks: {} },
        { cluster: 'C3', contender: 'none', scorePct: 50, durationMs: 1000, checks: {} },
        { cluster: 'C3', contender: 'rc-review', scorePct: 90, durationMs: 2000, checks: {} }
      ]
    };

    const next: BaselineSnapshot = {
      createdAt: '2027-03-01T00:00:00Z',
      tool: 'agy',
      model: 'gemini-5-preview',
      entries: [
        { cluster: 'C2', contender: 'none', scorePct: 95, durationMs: 1000, checks: {} },
        { cluster: 'C2', contender: 'rc-apply', scorePct: 95, durationMs: 2000, checks: {} },
        { cluster: 'C3', contender: 'none', scorePct: 55, durationMs: 1000, checks: {} },
        { cluster: 'C3', contender: 'rc-review', scorePct: 70, durationMs: 2000, checks: {} }
      ]
    };

    const findings = compareDrift(base, next);
    const c2Apply = findings.find((f) => f.cluster === 'C2' && f.contender === 'rc-apply');
    const c3Review = findings.find((f) => f.cluster === 'C3' && f.contender === 'rc-review');

    expect(c2Apply?.classification).toBe('OBSOLETE_SCAFFOLDING');
    expect(c3Review?.classification).toBe('REGRESSION_DRIFT');
  });
});
