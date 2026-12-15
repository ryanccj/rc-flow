import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compareDrift,
  gradeDeterministic,
  runTier1,
  runTier2,
  type BaselineSnapshot
} from '../evals/graders.js';

const REPO_ROOT = path.resolve(__dirname, '..');

describe('rc-flow evals graders', () => {
  it('passes Tier 1 structural, English-only, and token-budget checks on all 14 skills', async () => {
    const report = await runTier1(REPO_ROOT);
    expect(report.skillsChecked).toBe(14);
    expect(report.ok).toBe(true);
  });

  it('passes Tier 2 TF-IDF trigger routing with >= 90% Rank-1 and zero collisions', async () => {
    const report = await runTier2(REPO_ROOT);
    expect(report.ok).toBe(true);
    expect(report.rank1Pct).toBeGreaterThanOrEqual(90);
    expect(report.negativeMisfires).toEqual([]);
    expect(report.collisions).toEqual([]);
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
