import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApplyPlan } from '../src/commands/apply.js';
import { runArchive } from '../src/commands/archive.js';
import { runInit } from '../src/commands/init.js';
import { runLint } from '../src/commands/lint.js';
import { runNewChange } from '../src/commands/new.js';
import { runPr } from '../src/commands/pr.js';
import { runFinding, runStatus } from '../src/commands/status.js';

const tmpDirs: string[] = [];

async function makeTempRepo() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-lifecycle-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    await fs.rm(d, { recursive: true, force: true });
  }
});

describe('rc-flow full CLI lifecycle', () => {
  it('runs init -> new -> lint -> apply(plan) -> finding -> pr -> archive -> post-archive lint', async () => {
    const dir = await makeTempRepo();

    // 1. init
    const initRes = await runInit({ rootDir: dir, skills: 'all' });
    expect(initRes.installedSkills.length).toBe(14);
    expect(initRes.links.every((l) => l.state === 'ok')).toBe(true);

    // 2. new change
    const newRes = await runNewChange({
      rootDir: dir,
      type: 'feat',
      id: '101',
      slug: 'batch-inference',
      domain: 'core'
    });
    expect(newRes.changeId).toBe('feat-101-batch-inference');

    // Author delta spec, delta test, and a real test file with # Covers:
    const changeDir = path.join(dir, 'specs', 'changes', newRes.changeId);
    await fs.writeFile(
      path.join(changeDir, 'delta', 'core', 'spec.md'),
      '# Delta Spec\n\n## ADDED\n- **CORE-A1**: Batch endpoint must return per-item status.\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(changeDir, 'delta', 'core', 'test.md'),
      '# Delta Test\n\n## ADDED\n- [L1] **CORE-A1**: Unit test verifying batch response array.\n',
      'utf8'
    );
    await fs.mkdir(path.join(dir, 'tests'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'tests', 'batch.test.ts'),
      '// Covers: CORE-A1\nexport const ok = true;\n',
      'utf8'
    );

    // 3. lint should pass strictly with 1/1 L1 coverage
    const lintBefore = await runLint({ rootDir: dir, changeId: newRes.changeId, strict: true });
    expect(lintBefore.ok).toBe(true);
    expect(lintBefore.stats.coveredL1Items).toBe(1);
    expect(lintBefore.stats.l1TestItems).toBe(1);

    // 4. apply dry-run plan builds fresh-context bundle
    const applyPlan = await buildApplyPlan({
      rootDir: dir,
      changeId: newRes.changeId,
      tool: 'agy',
      model: 'gemini-4-neon-medium'
    });
    expect(applyPlan.command).toBe('agy');
    expect(applyPlan.contextFiles).toContain('specs/changes/feat-101-batch-inference/design.md');

    // 5. finding capture
    const finding = await runFinding({
      rootDir: dir,
      title: 'Missing retry jitter on worker',
      issue: '102',
      changeId: newRes.changeId
    });
    expect(finding.id).toBe('F-001');

    // 6. pr draft generation
    const pr = await runPr({ rootDir: dir, changeId: newRes.changeId, write: true });
    expect(pr.lintOk).toBe(true);
    expect(pr.commitTitle).toBe('feat: batch inference (#101)');
    expect(pr.markdown).toContain('CORE-A1');
    expect(pr.writtenPath).toBe('specs/changes/feat-101-batch-inference/pr-draft.md');

    // 7. archive merges delta spec.md & test.md into specs/domains/core/
    const arch = await runArchive({ rootDir: dir, changeId: newRes.changeId });
    expect(arch.postLintOk).toBe(true);
    expect(arch.mergedFiles).toContain('specs/domains/core/spec.md');
    expect(arch.mergedFiles).toContain('specs/domains/core/test.md');

    // 8. status reflects archived state
    const status = await runStatus(dir);
    expect(status.domains).toEqual(['core']);
    expect(status.changes).toEqual([]);
    expect(status.findings.length).toBe(1);
    expect(status.archivedCount).toBe(1);
  });

  it('catches orphan Covers IDs and missing Migration sections in rc lint', async () => {
    const dir = await makeTempRepo();
    await runInit({ rootDir: dir, skills: 'core' });
    const newRes = await runNewChange({ rootDir: dir, type: 'bug', id: '7', slug: 'bad-doc' });

    // Remove Migration section from design.md
    await fs.writeFile(
      path.join(dir, 'specs', 'changes', newRes.changeId, 'design.md'),
      '# Design\n\n## Contracts\nOnly contracts.\n',
      'utf8'
    );
    // Add orphan Covers annotation
    await fs.mkdir(path.join(dir, 'tests'), { recursive: true });
    await fs.writeFile(path.join(dir, 'tests', 'orphan.test.ts'), '// Covers: CORE-Z99\n', 'utf8');

    const report = await runLint({ rootDir: dir });
    expect(report.ok).toBe(false);
    const codes = report.errors.map((e) => e.code);
    expect(codes).toContain('MISSING_MIGRATION_SECTION');
    expect(codes).toContain('ORPHAN_COVER_ID');
  });
});
