import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApplyPlan } from '../src/commands/apply.js';
import { runArchive } from '../src/commands/archive.js';
import { runInit } from '../src/commands/init.js';
import { runLink } from '../src/commands/link.js';
import { runLint } from '../src/commands/lint.js';
import { runNewChange } from '../src/commands/new.js';
import { runPr } from '../src/commands/pr.js';
import { runFinding, runStatus } from '../src/commands/status.js';
import { runCli } from '../src/cli/index.js';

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

    // 1. init (--skills all installs all 14 skills including rc-eval + RULE.md; consolidated rc-principles stays absent)
    const initRes = await runInit({ rootDir: dir, skills: 'all' });
    expect(initRes.installedSkills.length).toBe(14);
    expect(initRes.installedSkills).toContain('rc-eval');
    expect(initRes.installedSkills).not.toContain('rc-principles');
    expect(initRes.installedSkills).toContain('rc-tidy');
    expect(initRes.installedSkills).toContain('rc-docs');
    expect(initRes.links.every((l) => l.state === 'ok')).toBe(true);
    await expect(
      fs.access(path.join(dir, '.agents', 'skills', 'rc-eval', 'RULE.md'))
    ).resolves.toBeUndefined();

    // 2. new change
    const newRes = await runNewChange({
      rootDir: dir,
      type: 'feat',
      id: '101',
      slug: 'batch-inference',
      domain: 'core'
    });
    expect(newRes.changeId).toBe('feat-101-batch-inference');

    const changeDir = path.join(dir, 'specs', 'changes', newRes.changeId);

    // Freshly scaffolded change has TBD Migration placeholders and MUST fail rc lint
    const lintDefaultTbd = await runLint({ rootDir: dir, changeId: newRes.changeId });
    expect(lintDefaultTbd.ok).toBe(false);
    expect(lintDefaultTbd.errors.map((e) => e.code)).toContain('EMPTY_MIGRATION_SECTION');

    // Fill design.md Migration section explicitly
    const designPath = path.join(changeDir, 'design.md');
    const designRaw = await fs.readFile(designPath, 'utf8');
    await fs.writeFile(designPath, designRaw.replaceAll(': TBD', ': None'), 'utf8');

    // Author delta spec (parent ID), delta test (sub-test-items a/b + L2 c), and tests with # Covers:
    await fs.writeFile(
      path.join(changeDir, 'delta', 'core', 'spec.md'),
      '# Delta Spec\n\n## ADDED\n- **CORE-A1**: Batch endpoint must return per-item status.\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(changeDir, 'delta', 'core', 'test.md'),
      [
        '# Delta Test',
        '',
        '## ADDED',
        '- [L1] **CORE-A1a**: Unit test verifying valid batch response array.',
        '- [L1] **CORE-A1b**: Unit test verifying partial failure payload.',
        '- [L2] **CORE-A1c**: API E2E batch endpoint smoke test.'
      ].join('\n') + '\n',
      'utf8'
    );
    await fs.mkdir(path.join(dir, 'tests'), { recursive: true });
    // Covering only parent CORE-A1 and CORE-A1a MUST leave CORE-A1b uncovered
    await fs.writeFile(
      path.join(dir, 'tests', 'batch.test.ts'),
      '// Covers: CORE-A1, CORE-A1a\nexport const ok = true;\n',
      'utf8'
    );

    const lintPartial = await runLint({ rootDir: dir, changeId: newRes.changeId, strict: true });
    expect(lintPartial.ok).toBe(false);
    expect(lintPartial.errors).toEqual([]);
    expect(lintPartial.warnings.map((w) => w.code)).toEqual(['UNCOVERED_L1_SPEC']);
    expect(lintPartial.warnings[0]?.message).toContain('CORE-A1b');

    // rc pr MUST block when L1 requirements are uncovered
    const prBlocked = await runPr({ rootDir: dir, changeId: newRes.changeId });
    expect(prBlocked.lintOk).toBe(false);
    expect(prBlocked.markdown).toContain('FAIL');

    // Cover CORE-A1b as well -> strict lint and rc pr both pass
    await fs.writeFile(
      path.join(dir, 'tests', 'batch.test.ts'),
      '// Covers: CORE-A1a, CORE-A1b\nexport const ok = true;\n',
      'utf8'
    );

    // 3. lint should pass strictly with 2/2 L1 coverage and report L2 visibility without failing --strict
    const lintBefore = await runLint({ rootDir: dir, changeId: newRes.changeId, strict: true });
    expect(lintBefore.ok).toBe(true);
    expect(lintBefore.stats.coveredL1Items).toBe(2);
    expect(lintBefore.stats.l1TestItems).toBe(2);
    expect(lintBefore.stats.l2TestItems).toBe(1);
    expect(lintBefore.stats.coveredL2Items).toBe(0);

    // 4. apply dry-run plan builds fresh-context bundles (including updated copilot CLI)
    const applyPlan = await buildApplyPlan({
      rootDir: dir,
      changeId: newRes.changeId,
      tool: 'agy',
      model: 'gemini-4-neon-medium'
    });
    expect(applyPlan.command).toBe('agy');
    expect(applyPlan.contextFiles).toContain('specs/changes/feat-101-batch-inference/design.md');

    const copilotPlan = await buildApplyPlan({
      rootDir: dir,
      changeId: newRes.changeId,
      tool: 'copilot',
      model: 'gpt-5'
    });
    expect(copilotPlan.command).toBe('copilot');
    expect(copilotPlan.args.slice(0, 3)).toEqual(['--model', 'gpt-5', '-i']);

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

  it('catches orphan Covers IDs, L2/L3 unknown Spec IDs, and missing Migration sections in rc lint', async () => {
    const dir = await makeTempRepo();
    const initCore = await runInit({ rootDir: dir, skills: 'core' });
    expect(initCore.installedSkills).toContain('rc-tidy');
    expect(initCore.installedSkills).not.toContain('rc-principles');
    expect(initCore.installedSkills).not.toContain('rc-eval');
    expect(initCore.installedSkills).not.toContain('rc-docs');

    const newRes = await runNewChange({ rootDir: dir, type: 'bug', id: '7', slug: 'bad-doc' });
    const changeDir = path.join(dir, 'specs', 'changes', newRes.changeId);

    // Remove Migration section from design.md
    await fs.writeFile(path.join(changeDir, 'design.md'), '# Design\n\n## Contracts\nOnly contracts.\n', 'utf8');
    // Reference unknown Spec ID in an L2 test item
    await fs.writeFile(
      path.join(changeDir, 'delta', 'core', 'test.md'),
      '# Delta Test\n\n## ADDED\n- [L2] **CORE-Z88**: Unknown L2 test reference.\n',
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
    expect(codes).toContain('TEST_PLAN_UNKNOWN_SPEC_ID');
  });

  it('aborts archive before mutating specs/domains/ when archive target already exists', async () => {
    const dir = await makeTempRepo();
    await runInit({ rootDir: dir, skills: 'core' });
    const newRes = await runNewChange({ rootDir: dir, type: 'feat', id: '55', slug: 'collide' });
    const changeDir = path.join(dir, 'specs', 'changes', newRes.changeId);

    await fs.writeFile(
      path.join(changeDir, 'delta', 'core', 'spec.md'),
      '# Delta\n\n## ADDED\n- **CORE-B1**: Should not be merged on archive collision.\n',
      'utf8'
    );

    const today = new Date().toISOString().slice(0, 10);
    await fs.mkdir(path.join(dir, 'specs', 'archive', `${today}-${newRes.changeId}`), {
      recursive: true
    });

    await expect(runArchive({ rootDir: dir, changeId: newRes.changeId })).rejects.toThrow(
      /Archive target already exists/
    );

    // specs/domains/core/spec.md must NOT have been created/mutated
    await expect(fs.access(path.join(dir, 'specs', 'domains', 'core', 'spec.md'))).rejects.toThrow();
  });

  it('supports hyphenated ticket keys (e.g. AIAVI-123) and test change type across new, lint, finding, and pr', async () => {
    const dir = await makeTempRepo();
    await runInit({ rootDir: dir, skills: 'core' });

    const newRes = await runNewChange({
      rootDir: dir,
      type: 'test',
      id: 'AIAVI-123',
      slug: 'add-e2e-coverage',
      domain: 'core'
    });
    expect(newRes.changeId).toBe('test-AIAVI-123-add-e2e-coverage');

    const changeDir = path.join(dir, 'specs', 'changes', newRes.changeId);
    const proposal = await fs.readFile(path.join(changeDir, 'proposal.md'), 'utf8');
    expect(proposal).toContain('- **Type**: `test`');
    expect(proposal).toContain('- **Issue**: AIAVI-123');
    expect(proposal).not.toContain('#AIAVI');

    const tasks = await fs.readFile(path.join(changeDir, 'tasks.md'), 'utf8');
    expect(tasks).toContain('> Test Mode:');
    expect(tasks).toContain('AIAVI-123');

    const designPath = path.join(changeDir, 'design.md');
    const designRaw = await fs.readFile(designPath, 'utf8');
    await fs.writeFile(designPath, designRaw.replaceAll(': TBD', ': None'), 'utf8');

    await fs.writeFile(
      path.join(changeDir, 'delta', 'core', 'spec.md'),
      '# Delta Spec\n\n## ADDED\n- **CORE-T1**: Retry policy must back off exponentially.\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(changeDir, 'delta', 'core', 'test.md'),
      '# Delta Test\n\n## ADDED\n- [L1] **CORE-T1**: Unit test verifying exponential backoff.\n',
      'utf8'
    );
    await fs.mkdir(path.join(dir, 'tests'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'tests', 'retry.test.ts'),
      '// Covers: CORE-T1\nexport const ok = true;\n',
      'utf8'
    );

    const lintReport = await runLint({ rootDir: dir, changeId: newRes.changeId, strict: true });
    expect(lintReport.errors).toEqual([]);
    expect(lintReport.warnings).toEqual([]);
    expect(lintReport.ok).toBe(true);

    const finding = await runFinding({
      rootDir: dir,
      title: 'Flaky timeout in staging',
      issue: 'AIAVI-124',
      changeId: newRes.changeId
    });
    const findingContent = await fs.readFile(path.join(dir, finding.filePath), 'utf8');
    expect(findingContent).toContain('- **Issue**: AIAVI-124');

    const pr = await runPr({ rootDir: dir, changeId: newRes.changeId });
    expect(pr.lintOk).toBe(true);
    expect(pr.commitTitle).toBe('test: add e2e coverage (AIAVI-123)');
    expect(pr.markdown).toContain('- **Issue**: AIAVI-123');
  });

  it('scaffolds structured templates, resolves domain code and conditional Purpose, supports specs/templates overrides, and archives Purpose + WHEN/THEN specs', async () => {
    const dir = await makeTempRepo();
    await runInit({ rootDir: dir, skills: 'core' });

    // Register an `inference` domain with code `INF` in specs/README.md
    const readmePath = path.join(dir, 'specs', 'README.md');
    const readmeRaw = await fs.readFile(readmePath, 'utf8');
    await fs.writeFile(
      readmePath,
      `${readmeRaw.trimEnd()}\n| \`INF\` | \`inference\` | AI model serving & batching |\n`,
      'utf8'
    );

    // 1. First change for a brand-new domain includes ## Purpose, resolved INF code, structured design/tasks
    const first = await runNewChange({
      rootDir: dir,
      type: 'feat',
      id: 'AIAVI-201',
      slug: 'timeout-guard',
      domain: 'inference'
    });
    const firstDir = path.join(dir, 'specs', 'changes', first.changeId);

    const proposal = await fs.readFile(path.join(firstDir, 'proposal.md'), 'utf8');
    expect(proposal).toContain('## Affected Domains');
    expect(proposal).toContain('`inference` (`INF`)');

    const design = await fs.readFile(path.join(firstDir, 'design.md'), 'utf8');
    expect(design).toContain('## Context & Technical Non-Goals');
    expect(design).toContain('## Risks & Mitigations');
    expect(design).toContain('## Migration & Compatibility');
    expect(design).toContain('## Open Questions');

    const tasks = await fs.readFile(path.join(firstDir, 'tasks.md'), 'utf8');
    expect(tasks).toContain('## 1. Slice 1');
    expect(tasks).toContain('- [ ] 1.1 [L1]');

    const deltaSpec = await fs.readFile(path.join(firstDir, 'delta', 'inference', 'spec.md'), 'utf8');
    expect(deltaSpec).toContain('## Purpose');
    expect(deltaSpec).toContain('### INF-A1:');
    expect(deltaSpec).toContain('- **WHEN**');
    expect(deltaSpec).toContain('- **THEN**');

    const deltaTest = await fs.readFile(path.join(firstDir, 'delta', 'inference', 'test.md'), 'utf8');
    expect(deltaTest).toContain('**INF-A1a**');

    // Fill design Migration + concrete Purpose & heading spec with WHEN/THEN and archive
    await fs.writeFile(path.join(firstDir, 'design.md'), design.replaceAll(': TBD', ': None'), 'utf8');
    await fs.writeFile(
      path.join(firstDir, 'delta', 'inference', 'spec.md'),
      [
        '# Delta Spec: inference (feat-AIAVI-201-timeout-guard)',
        '',
        '## Purpose',
        'Owns AI inference admission control and request deadline enforcement.',
        '',
        '## ADDED',
        '### INF-A1: Inference deadline enforcement',
        'The gateway MUST abort overdue inference requests.',
        '- **WHEN** inference duration exceeds configured timeout',
        '- **THEN** return HTTP 504 with Retry-After header'
      ].join('\n') + '\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(firstDir, 'delta', 'inference', 'test.md'),
      '# Delta Test\n\n## ADDED\n- [L1] **INF-A1a**: Unit test returning 504 on timeout.\n',
      'utf8'
    );
    await fs.mkdir(path.join(dir, 'tests'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'tests', 'inference.test.ts'),
      '// Covers: INF-A1a\nexport const ok = true;\n',
      'utf8'
    );

    const arch = await runArchive({ rootDir: dir, changeId: first.changeId });
    expect(arch.postLintOk).toBe(true);

    const domainSpec = await fs.readFile(
      path.join(dir, 'specs', 'domains', 'inference', 'spec.md'),
      'utf8'
    );
    expect(domainSpec).toContain(
      '## Purpose\nOwns AI inference admission control and request deadline enforcement.'
    );
    expect(domainSpec).toContain('### INF-A1: Inference deadline enforcement');
    expect(domainSpec).toContain('- **WHEN** inference duration exceeds configured timeout');

    // 2. Second change for an EXISTING domain omits ## Purpose and honors specs/templates/ overrides
    await fs.mkdir(path.join(dir, 'specs', 'templates'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'specs', 'templates', 'design.md'),
      [
        '# Custom Company Design: {{changeId}}',
        '',
        '## Security & K8s Checklist',
        '- Cluster: {{domain}} ({{domainCode}})',
        '',
        '## Migration & Compatibility',
        '- None'
      ].join('\n') + '\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(dir, 'specs', 'templates', 'tasks.feat.md'),
      '# Custom Feat Tasks: {{changeId}}\n\n## 1. Custom Slice\n- [ ] 1.1 [L1] Custom step for {{issueRef}}\n',
      'utf8'
    );

    const second = await runNewChange({
      rootDir: dir,
      type: 'feat',
      id: 'AIAVI-202',
      slug: 'batch-cap',
      domain: 'inference'
    });
    const secondDir = path.join(dir, 'specs', 'changes', second.changeId);

    const customDesign = await fs.readFile(path.join(secondDir, 'design.md'), 'utf8');
    expect(customDesign).toContain('# Custom Company Design: feat-AIAVI-202-batch-cap');
    expect(customDesign).toContain('- Cluster: inference (INF)');

    const customTasks = await fs.readFile(path.join(secondDir, 'tasks.md'), 'utf8');
    expect(customTasks).toContain('# Custom Feat Tasks: feat-AIAVI-202-batch-cap');
    expect(customTasks).toContain('Custom step for AIAVI-202');

    // Non-overridden files still fall back cleanly to built-in templates, and existing domain omits ## Purpose
    const secondProposal = await fs.readFile(path.join(secondDir, 'proposal.md'), 'utf8');
    expect(secondProposal).toContain('# Proposal: feat-AIAVI-202-batch-cap');

    const secondDeltaSpec = await fs.readFile(
      path.join(secondDir, 'delta', 'inference', 'spec.md'),
      'utf8'
    );
    expect(secondDeltaSpec).not.toContain('## Purpose');
    expect(secondDeltaSpec).toContain('### INF-A1:');
  });

  it('ignores commented template examples in rc lint & rc archive, rejects ### Requirement:, and applies directory-first tasks.md override', async () => {
    const dir = await makeTempRepo();
    await runInit({ rootDir: dir, skills: 'core' });

    // Directory-first override: a single specs/templates/tasks.md overrides feat and bug alike
    await fs.mkdir(path.join(dir, 'specs', 'templates'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'specs', 'templates', 'tasks.md'),
      '# Unified Tasks: {{changeId}}\n- [ ] 1.1 [L1] Unified step for {{type}}\n',
      'utf8'
    );

    const fresh = await runNewChange({
      rootDir: dir,
      type: 'bug',
      id: '301',
      slug: 'comment-safety',
      domain: 'core'
    });
    const freshDir = path.join(dir, 'specs', 'changes', fresh.changeId);
    expect(await fs.readFile(path.join(freshDir, 'tasks.md'), 'utf8')).toContain(
      'Unified step for bug'
    );

    // Replace Migration TBDs only; keep default commented example blocks untouched in spec.md/test.md
    const designRaw = await fs.readFile(path.join(freshDir, 'design.md'), 'utf8');
    await fs.writeFile(path.join(freshDir, 'design.md'), designRaw.replaceAll(': TBD', ': None'), 'utf8');

    const lintFresh = await runLint({ rootDir: dir, changeId: fresh.changeId, strict: true });
    expect(lintFresh.ok).toBe(true);
    expect(lintFresh.stats.specIds).toBe(0);
    expect(lintFresh.stats.l1TestItems).toBe(0);
    expect(lintFresh.warnings).toEqual([]);

    // Legacy ### Requirement: headings must fail rc lint in both delta and domain specs
    await fs.writeFile(
      path.join(freshDir, 'delta', 'core', 'spec.md'),
      '# Delta Spec\n\n## ADDED\n### Requirement: Legacy export\nThe system SHALL export CSV.\n',
      'utf8'
    );
    const lintLegacy = await runLint({ rootDir: dir, changeId: fresh.changeId });
    expect(lintLegacy.ok).toBe(false);
    expect(lintLegacy.errors.map((e) => e.code)).toContain('LEGACY_REQUIREMENT_HEADING');

    // Also test archiving a delta with only commented template examples does not pollute domain spec/test
    const clean = await runNewChange({
      rootDir: dir,
      type: 'feat',
      id: '302',
      slug: 'empty-delta',
      domain: 'core'
    });
    const cleanDir = path.join(dir, 'specs', 'changes', clean.changeId);
    const cleanDesign = await fs.readFile(path.join(cleanDir, 'design.md'), 'utf8');
    await fs.writeFile(path.join(cleanDir, 'design.md'), cleanDesign.replaceAll(': TBD', ': None'), 'utf8');

    await runArchive({ rootDir: dir, changeId: clean.changeId });
    const domainSpec = await fs.readFile(path.join(dir, 'specs', 'domains', 'core', 'spec.md'), 'utf8');
    const domainTest = await fs.readFile(path.join(dir, 'specs', 'domains', 'core', 'test.md'), 'utf8');
    expect(domainSpec).not.toContain('CORE-A1');
    expect(domainTest).not.toContain('CORE-A1a');
  });

  it('protects real files and custom skills from data loss across rc init, rc init --force, and rc link when reverse symlinks exist', async () => {
    // 1. Reverse instruction symlink AGENTS.md -> CLAUDE.md
    const dir = await makeTempRepo();
    const claudePath = path.join(dir, 'CLAUDE.md');
    const agentsPath = path.join(dir, 'AGENTS.md');
    await fs.writeFile(claudePath, '# Original CLAUDE.md\n', 'utf8');
    await fs.symlink('CLAUDE.md', agentsPath, 'file');

    const initNoForce = await runInit({ rootDir: dir, skills: 'core', force: false });
    expect(initNoForce.links.find((l) => l.linkPath === 'CLAUDE.md')?.state).toBe('conflict-cycle');
    expect(await fs.readFile(claudePath, 'utf8')).toBe('# Original CLAUDE.md\n');

    const initForce = await runInit({ rootDir: dir, skills: 'core', force: true });
    expect(initForce.links.find((l) => l.linkPath === 'CLAUDE.md')?.state).toBe('conflict-cycle');
    expect(initForce.createdFiles).not.toContain('AGENTS.md');
    expect(await fs.readFile(claudePath, 'utf8')).toBe('# Original CLAUDE.md\n');

    const linkCheck = await runLink({ rootDir: dir, check: true });
    expect(linkCheck.ok).toBe(false);
    expect(linkCheck.statuses.find((s) => s.linkPath === 'CLAUDE.md')?.state).toBe('conflict-cycle');

    const linkForce = await runLink({ rootDir: dir, force: true });
    expect(linkForce.ok).toBe(false);
    expect(linkForce.statuses.find((s) => s.linkPath === 'CLAUDE.md')?.state).toBe('conflict-cycle');
    expect(await fs.readFile(claudePath, 'utf8')).toBe('# Original CLAUDE.md\n');

    // Verify CLI sets non-zero exitCode on rc init when conflict-cycle is encountered
    const prevExitCode = process.exitCode;
    const origLog = console.log;
    console.log = () => {};
    try {
      process.exitCode = undefined;
      await runCli(['node', 'rc', 'init', '-d', dir, '--skills', 'core', '--force']);
      expect(process.exitCode).toBe(1);
    } finally {
      console.log = origLog;
      process.exitCode = prevExitCode;
    }

    // 2. Reverse skills directory .agents/skills -> ../.claude/skills
    const skillsDirRepo = await makeTempRepo();
    await fs.mkdir(path.join(skillsDirRepo, '.claude', 'skills', 'user-skill'), { recursive: true });
    await fs.writeFile(
      path.join(skillsDirRepo, '.claude', 'skills', 'user-skill', 'SKILL.md'),
      '# User Custom Skill\n',
      'utf8'
    );
    await fs.mkdir(path.join(skillsDirRepo, '.agents'), { recursive: true });
    await fs.symlink(
      path.join('..', '.claude', 'skills'),
      path.join(skillsDirRepo, '.agents', 'skills'),
      'dir'
    );

    const revSkillsInit = await runInit({ rootDir: skillsDirRepo, skills: 'core', force: true });
    expect(
      revSkillsInit.links.some(
        (l) => l.linkPath === path.join('.claude', 'skills') && l.state === 'conflict-cycle'
      )
    ).toBe(true);
    // Must not overwrite or copy rc-flow skills through the reverse symlink into .claude/skills/
    expect(revSkillsInit.installedSkills).toEqual([]);
    expect(
      await fs.readFile(path.join(skillsDirRepo, '.claude', 'skills', 'user-skill', 'SKILL.md'), 'utf8')
    ).toBe('# User Custom Skill\n');
    await expect(
      fs.lstat(path.join(skillsDirRepo, '.claude', 'skills', 'rc-plan'))
    ).rejects.toThrow();
  });

  it('never follows dangling symlinks during rc init and unlinks non-reverse symlinks before copying with --force', async () => {
    const dir = await makeTempRepo();
    await fs.mkdir(path.join(dir, 'specs'), { recursive: true });
    await fs.mkdir(path.join(dir, '.agents', 'skills', 'rc-plan'), { recursive: true });

    const missingAgents = path.join(dir, 'MISSING_AGENTS.md');
    const missingReadme = path.join(dir, 'MISSING_README.md');
    const missingSkill = path.join(dir, 'MISSING_SKILL.md');

    await fs.symlink('MISSING_AGENTS.md', path.join(dir, 'AGENTS.md'), 'file');
    await fs.symlink(path.join('..', 'MISSING_README.md'), path.join(dir, 'specs', 'README.md'), 'file');
    await fs.symlink(
      path.join('..', '..', '..', 'MISSING_SKILL.md'),
      path.join(dir, '.agents', 'skills', 'rc-plan', 'SKILL.md'),
      'file'
    );

    // Without --force: dangling symlinks must NOT be followed
    await runInit({ rootDir: dir, skills: 'core', force: false });
    await expect(fs.lstat(missingAgents)).rejects.toThrow();
    await expect(fs.lstat(missingReadme)).rejects.toThrow();
    await expect(fs.lstat(missingSkill)).rejects.toThrow();
    expect((await fs.lstat(path.join(dir, 'AGENTS.md'))).isSymbolicLink()).toBe(true);

    // With --force: non-reverse dangling symlinks are unlinked first and replaced with real files, never creating targets
    const forced = await runInit({ rootDir: dir, skills: 'core', force: true });
    expect(forced.links.every((l) => l.state === 'ok')).toBe(true);
    await expect(fs.lstat(missingAgents)).rejects.toThrow();
    await expect(fs.lstat(missingReadme)).rejects.toThrow();
    await expect(fs.lstat(missingSkill)).rejects.toThrow();

    expect((await fs.lstat(path.join(dir, 'AGENTS.md'))).isFile()).toBe(true);
    expect((await fs.lstat(path.join(dir, 'AGENTS.md'))).isSymbolicLink()).toBe(false);
    expect((await fs.lstat(path.join(dir, 'specs', 'README.md'))).isFile()).toBe(true);
    expect((await fs.lstat(path.join(dir, '.agents', 'skills', 'rc-plan', 'SKILL.md'))).isFile()).toBe(
      true
    );
  });

  it('filters gitignored # Covers: files (warning + excluding from coverage) and silently skips gitignored skills', async () => {
    const dir = await makeTempRepo();
    execFileSync('git', ['init'], { cwd: dir, stdio: 'pipe' });

    await runInit({ rootDir: dir, skills: 'core' });

    await fs.writeFile(
      path.join(dir, '.gitignore'),
      ['.rc-flow/', 'tests/local_only.test.ts', '.agents/skills/local-wip/'].join('\n') + '\n',
      'utf8'
    );

    await fs.mkdir(path.join(dir, 'specs', 'domains', 'core'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'specs', 'domains', 'core', 'spec.md'),
      [
        '# core: Specification',
        '- **CORE-A1**: Auth token validation.',
        '- **CORE-A2**: Batch job ingestion.'
      ].join('\n') + '\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(dir, 'specs', 'domains', 'core', 'test.md'),
      [
        '# core: Test Plan',
        '- [L1] **CORE-A1**: Unit test for auth token validation.',
        '- [L1] **CORE-A2a**: Unit test for batch payload schema.',
        '- [L2] **CORE-A2b**: API integration test for batch ingestion.'
      ].join('\n') + '\n',
      'utf8'
    );

    await fs.mkdir(path.join(dir, 'tests'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'tests', 'local_only.test.ts'),
      '// Covers: CORE-A1\nexport const localOnly = true;\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(dir, 'tests', 'tracked.test.ts'),
      '// Covers: CORE-A2a, CORE-A2b\nexport const tracked = true;\n',
      'utf8'
    );

    // Gitignored local WIP skill with invalid frontmatter must be silently skipped
    await fs.mkdir(path.join(dir, '.agents', 'skills', 'local-wip'), { recursive: true });
    await fs.writeFile(
      path.join(dir, '.agents', 'skills', 'local-wip', 'SKILL.md'),
      '# Draft skill without YAML frontmatter\n',
      'utf8'
    );

    const report = await runLint({ rootDir: dir });
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);

    const warningCodes = report.warnings.map((w) => w.code);
    expect(warningCodes).toContain('GITIGNORED_COVER_FILE');
    expect(warningCodes).toContain('UNCOVERED_L1_SPEC');
    expect(report.warnings.find((w) => w.code === 'GITIGNORED_COVER_FILE')?.file).toBe(
      path.join('tests', 'local_only.test.ts')
    );

    expect(report.stats.l1TestItems).toBe(2);
    expect(report.stats.coveredL1Items).toBe(1);
    expect(report.stats.l2TestItems).toBe(1);
    expect(report.stats.coveredL2Items).toBe(1);
    expect(report.stats.coverAnnotations).toBe(2);
    expect(report.stats.skillsChecked).toBe(9);
  });

  it('skips _- and .-prefixed directories in specs/domains/ and specs/changes/ consistently across lint and status', async () => {
    const dir = await makeTempRepo();
    await runInit({ rootDir: dir, skills: 'core' });

    // Valid domain + change
    await fs.mkdir(path.join(dir, 'specs', 'domains', 'core'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'specs', 'domains', 'core', 'spec.md'),
      '# core: Specification\n- **CORE-A1**: Active spec.\n',
      'utf8'
    );
    const activeChange = await runNewChange({
      rootDir: dir,
      type: 'feat',
      id: '401',
      slug: 'active-work',
      domain: 'core'
    });
    const designPath = path.join(dir, 'specs', 'changes', activeChange.changeId, 'design.md');
    const designRaw = await fs.readFile(designPath, 'utf8');
    await fs.writeFile(designPath, designRaw.replaceAll(': TBD', ': None'), 'utf8');

    // Ignored brownfield/hidden folders containing intentionally invalid legacy content
    await fs.mkdir(path.join(dir, 'specs', 'domains', '_legacy'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'specs', 'domains', '_legacy', 'spec.md'),
      '### Requirement: Legacy unmigrated spec\n',
      'utf8'
    );
    await fs.mkdir(path.join(dir, 'specs', 'domains', '.hidden'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'specs', 'domains', '.hidden', 'spec.md'),
      '### Requirement: Hidden doc\n',
      'utf8'
    );
    await fs.mkdir(path.join(dir, 'specs', 'changes', '_drafts'), { recursive: true });
    await fs.mkdir(path.join(dir, 'specs', 'changes', '.scratch'), { recursive: true });

    const lintReport = await runLint({ rootDir: dir, strict: true });
    expect(lintReport.errors).toEqual([]);
    expect(lintReport.warnings).toEqual([]);
    expect(lintReport.ok).toBe(true);
    expect(lintReport.stats.domains).toBe(1);
    expect(lintReport.stats.activeChanges).toBe(1);

    const status = await runStatus(dir);
    expect(status.domains).toEqual(['core']);
    expect(status.changes.map((c) => c.id)).toEqual([activeChange.changeId]);
  });
});
