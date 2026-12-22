import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCli } from '../src/cli/index.js';
import { runArchive } from '../src/commands/archive.js';
import {
  extractResolvedFindingsFromProposal,
  listFindings,
  normalizeFindingId,
  runCloseFinding,
  runFinding
} from '../src/commands/finding.js';
import { runInit } from '../src/commands/init.js';
import { runLint } from '../src/commands/lint.js';
import { runNewChange } from '../src/commands/new.js';
import { runFinding as runFindingViaStatus, runStatus } from '../src/commands/status.js';

const tmpDirs: string[] = [];

async function makeTempRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-findings-'));
  tmpDirs.push(dir);
  await runInit({ rootDir: dir, skills: 'core' });
  return dir;
}

async function captureCli(argv: string[]): Promise<string[]> {
  const lines: string[] = [];
  const logSpy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    lines.push(args.map((a) => String(a)).join(' '));
  });
  try {
    await runCli(['node', 'rc', ...argv]);
    return lines;
  } finally {
    logSpy.mockRestore();
  }
}

afterEach(async () => {
  process.exitCode = undefined;
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    await fs.rm(d, { recursive: true, force: true });
  }
});

describe('specs/findings lifecycle', () => {
  it('normalizes finding IDs and parses proposal Resolves Findings cleanly', () => {
    expect(normalizeFindingId('F-001')).toBe('F-001');
    expect(normalizeFindingId('f-001')).toBe('F-001');
    expect(normalizeFindingId('f-3')).toBe('F-003');
    expect(normalizeFindingId('1')).toBe('F-001');
    expect(normalizeFindingId('`F-042`')).toBe('F-042');
    expect(normalizeFindingId('0')).toBeUndefined();
    expect(normalizeFindingId('CORE-A1')).toBeUndefined();
    expect(normalizeFindingId('invalid')).toBeUndefined();

    expect(
      extractResolvedFindingsFromProposal('# Proposal\n- **Resolves Findings**: None\n')
    ).toEqual([]);
    expect(
      extractResolvedFindingsFromProposal('# Proposal\n- **Resolves Findings**: N/A\n')
    ).toEqual([]);
    expect(
      extractResolvedFindingsFromProposal('# Proposal\n- **Resolves Findings**: TBD\n')
    ).toEqual([]);
    expect(
      extractResolvedFindingsFromProposal(
        '# Proposal\n<!-- - **Resolves Findings**: F-009 -->\n- **Resolves Findings**: F-001, f-3, `F-001` <!-- F-099 -->\n'
      )
    ).toEqual(['F-001', 'F-003']);
  });

  it('allocates strictly monotonic IDs across active, archive/, and archived/ directories', async () => {
    const dir = await makeTempRepo();

    const f1 = await runFinding({ rootDir: dir, title: 'First finding', severity: 'low' });
    const f2 = await runFindingViaStatus({ rootDir: dir, title: 'Second finding', issue: '42' });
    expect(f1.id).toBe('F-001');
    expect(f2.id).toBe('F-002');

    // Close the highest-numbered finding (F-002 -> archive/)
    await runCloseFinding({ rootDir: dir, id: '2', status: 'resolved', by: 'feat-42-fix' });

    // Next finding MUST be F-003, never reusing F-002
    const f3 = await runFinding({ rootDir: dir, title: 'Third finding' });
    expect(f3.id).toBe('F-003');

    // Also respect legacy specs/findings/archived/ fallback directory
    const legacyArchivedDir = path.join(dir, 'specs', 'findings', 'archived');
    await fs.mkdir(legacyArchivedDir, { recursive: true });
    await fs.writeFile(
      path.join(legacyArchivedDir, 'F-007-legacy-debt.md'),
      '# F-007: Legacy debt\n\n- **Status**: resolved\n',
      'utf8'
    );

    const f8 = await runFinding({ rootDir: dir, title: 'After legacy archive' });
    expect(f8.id).toBe('F-008');

    const all = await listFindings(dir);
    expect(all.map((r) => r.id)).toEqual(['F-001', 'F-002', 'F-003', 'F-007', 'F-008']);
  });

  it('supports runCloseFinding with status, by, note, dryRun, invalid ID, duplicate close, and --force', async () => {
    const dir = await makeTempRepo();

    const f1 = await runFinding({
      rootDir: dir,
      title: 'Missing retry jitter',
      issue: '101',
      changeId: 'feat-100-worker',
      severity: 'high'
    });

    // Invalid ID fails cleanly
    await expect(runCloseFinding({ rootDir: dir, id: 'not-a-finding' })).rejects.toThrow(
      /Invalid finding ID/
    );

    // Nonexistent ID fails cleanly
    await expect(runCloseFinding({ rootDir: dir, id: 'F-999' })).rejects.toThrow(
      /Finding not found: F-999/
    );

    // Dry-run previews without modifying or moving the file
    const dryRes = await runCloseFinding({
      rootDir: dir,
      id: 'f-1',
      status: 'wontfix',
      by: 'PR #200',
      note: 'Out of scope',
      dryRun: true
    });
    expect(dryRes.dryRun).toBe(true);
    expect(dryRes.id).toBe('F-001');
    expect(dryRes.toPath).toBe(path.join('specs', 'findings', 'archive', 'F-001-missing-retry-jitter.md'));
    await expect(fs.access(path.join(dir, f1.filePath))).resolves.toBeUndefined();
    await expect(fs.access(path.join(dir, dryRes.toPath))).rejects.toThrow();

    // Real close updates metadata, appends ## Resolution, and moves file to archive/
    const closed = await runCloseFinding({
      rootDir: dir,
      id: '1',
      status: 'wontfix',
      by: 'chore-200-triage',
      note: 'Acceptable behavior under current SLA.'
    });
    expect(closed.id).toBe('F-001');
    expect(closed.status).toBe('wontfix');
    expect(closed.moved).toBe(true);
    await expect(fs.access(path.join(dir, f1.filePath))).rejects.toThrow();

    const archivedContent = await fs.readFile(path.join(dir, closed.toPath), 'utf8');
    expect(archivedContent).toContain('- **Status**: wontfix');
    expect(archivedContent).toContain('- **Resolved By**: chore-200-triage');
    expect(archivedContent).toMatch(/- \*\*Resolved Date\*\*: \d{4}-\d{2}-\d{2}/);
    expect(archivedContent).toContain('## Resolution\nAcceptable behavior under current SLA.');

    // Duplicate close without --force fails cleanly
    await expect(
      runCloseFinding({ rootDir: dir, id: 'F-001', status: 'superseded' })
    ).rejects.toThrow(/already closed/);

    // Duplicate close WITH --force updates in place
    const forced = await runCloseFinding({
      rootDir: dir,
      id: 'F-001',
      status: 'superseded',
      by: 'feat-205-new-worker',
      note: 'Superseded by redesigned worker pool.',
      force: true
    });
    expect(forced.status).toBe('superseded');
    expect(forced.moved).toBe(false);
    const forcedContent = await fs.readFile(path.join(dir, forced.toPath), 'utf8');
    expect(forcedContent).toContain('- **Status**: superseded');
    expect(forcedContent).toContain('- **Resolved By**: feat-205-new-worker');
    expect(forcedContent).toContain('Superseded by redesigned worker pool.');
    expect(forcedContent).not.toContain('Acceptable behavior under current SLA.');

    // Verify listFindings parses all structured metadata fields accurately
    const [parsed] = await listFindings(dir);
    expect(parsed).toMatchObject({
      id: 'F-001',
      title: 'Missing retry jitter',
      status: 'superseded',
      isOpen: false,
      archived: true,
      severity: 'high',
      issue: '#101',
      discoveredDuring: 'feat-100-worker',
      resolvedBy: 'feat-205-new-worker'
    });
    expect(parsed?.resolvedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('distinguishes open vs closed findings in listFindings and runStatus including manual Status edits', async () => {
    const dir = await makeTempRepo();

    const f1 = await runFinding({ rootDir: dir, title: 'Active memory leak', severity: 'high' });
    const f2 = await runFinding({ rootDir: dir, title: 'Manually marked resolved' });
    const f3 = await runFinding({ rootDir: dir, title: 'Archived finding' });

    // Manually edit F-002 top-level file to Status: resolved without moving it
    const f2Abs = path.join(dir, f2.filePath);
    const f2Raw = await fs.readFile(f2Abs, 'utf8');
    await fs.writeFile(f2Abs, f2Raw.replace('- **Status**: open', '- **Status**: resolved'), 'utf8');

    // Formally archive F-003
    await runCloseFinding({ rootDir: dir, id: f3.id, status: 'resolved', by: 'fix-300' });

    const all = await listFindings(dir);
    expect(all.map((r) => ({ id: r.id, status: r.status, isOpen: r.isOpen, archived: r.archived }))).toEqual([
      { id: 'F-001', status: 'open', isOpen: true, archived: false },
      { id: 'F-002', status: 'resolved', isOpen: false, archived: false },
      { id: 'F-003', status: 'resolved', isOpen: false, archived: true }
    ]);

    const openOnly = await listFindings(dir, { filter: 'open' });
    expect(openOnly.map((r) => r.id)).toEqual(['F-001']);

    const closedOnly = await listFindings(dir, { filter: 'closed' });
    expect(closedOnly.map((r) => r.id)).toEqual(['F-002', 'F-003']);

    const status = await runStatus(dir);
    expect(status.findings).toEqual([path.basename(f1.filePath)]);
    expect(status.openFindingIds).toEqual(['F-001']);
    expect(status.closedFindings).toEqual([
      path.basename(f2.filePath),
      path.basename(f3.filePath)
    ]);
  });

  it('auto-archives declared findings during runArchive (real and dry-run) and warns/skips missing or already-closed findings', async () => {
    const dir = await makeTempRepo();

    const f1 = await runFinding({ rootDir: dir, title: 'Fix batch timeout', severity: 'high' });
    const f2 = await runFinding({ rootDir: dir, title: 'Already closed debt', severity: 'low' });
    const f3 = await runFinding({ rootDir: dir, title: 'Unrelated open finding', severity: 'medium' });

    await runCloseFinding({ rootDir: dir, id: f2.id, status: 'wontfix', by: 'triage' });

    // Create change referencing F-001 (open), F-002 (already closed), and F-099 (missing)
    const change = await runNewChange({
      rootDir: dir,
      type: 'bug',
      id: '401',
      slug: 'timeout-fix',
      domain: 'core',
      findings: ['f-1', 'F-002', '99']
    });
    const changeDir = path.join(dir, 'specs', 'changes', change.changeId);
    const proposal = await fs.readFile(path.join(changeDir, 'proposal.md'), 'utf8');
    expect(proposal).toContain('- **Resolves Findings**: F-001, F-002, F-099');

    // Fill design.md Migration section so lint only flags finding warnings
    const designPath = path.join(changeDir, 'design.md');
    const designRaw = await fs.readFile(designPath, 'utf8');
    await fs.writeFile(designPath, designRaw.replaceAll(': TBD', ': None'), 'utf8');

    // rc lint warns UNKNOWN_FINDING_REF for F-099 and ALREADY_CLOSED_FINDING for F-002 (not for open F-001)
    const lintReport = await runLint({ rootDir: dir, changeId: change.changeId });
    expect(lintReport.ok).toBe(true); // warnings only, not errors
    const warnCodes = lintReport.warnings.map((w) => w.code);
    expect(warnCodes).toContain('UNKNOWN_FINDING_REF');
    expect(warnCodes).toContain('ALREADY_CLOSED_FINDING');
    expect(lintReport.warnings.find((w) => w.code === 'UNKNOWN_FINDING_REF')?.message).toContain(
      'F-099'
    );
    expect(lintReport.warnings.find((w) => w.code === 'ALREADY_CLOSED_FINDING')?.message).toContain(
      'F-002'
    );
    expect(lintReport.warnings.some((w) => w.message.includes('F-001'))).toBe(false);

    // Dry-run archive previews auto-archival and skips without mutating anything
    const dryArchive = await runArchive({
      rootDir: dir,
      changeId: change.changeId,
      dryRun: true
    });
    expect(dryArchive.archivedFindings).toEqual([
      {
        id: 'F-001',
        fromPath: f1.filePath,
        toPath: path.join('specs', 'findings', 'archive', path.basename(f1.filePath))
      }
    ]);
    expect(dryArchive.skippedFindings.map((s) => ({ id: s.id, reason: s.reason }))).toEqual([
      { id: 'F-002', reason: 'already-closed' },
      { id: 'F-099', reason: 'not-found' }
    ]);
    // F-001 must still exist in top-level specs/findings/ after dry-run
    await expect(fs.access(path.join(dir, f1.filePath))).resolves.toBeUndefined();

    // Real archive succeeds without aborting on skipped findings, marks F-001 resolved, and moves it
    const arch = await runArchive({ rootDir: dir, changeId: change.changeId });
    expect(arch.postLintOk).toBe(true);
    expect(arch.archivedFindings).toHaveLength(1);
    expect(arch.archivedFindings[0]?.id).toBe('F-001');
    expect(arch.skippedFindings).toHaveLength(2);

    await expect(fs.access(path.join(dir, f1.filePath))).rejects.toThrow();
    const archivedF1 = await fs.readFile(path.join(dir, arch.archivedFindings[0]!.toPath), 'utf8');
    expect(archivedF1).toContain('- **Status**: resolved');
    expect(archivedF1).toContain(`- **Resolved By**: ${change.changeId}`);
    expect(archivedF1).toMatch(/- \*\*Resolved Date\*\*: \d{4}-\d{2}-\d{2}/);

    // Unrelated F-003 remains open
    const statusAfter = await runStatus(dir);
    expect(statusAfter.openFindingIds).toEqual([f3.id]);
    expect(statusAfter.closedFindings).toHaveLength(2);
  });

  it('parses Commander CLI invocations for finding creation, close, list, new -f, status, and archive', async () => {
    const dir = await makeTempRepo();

    // 1. Backwards-compatible `rc finding "<title>"` with flags
    const createOut = await captureCli([
      'finding',
      'Missing metrics label',
      '-i',
      '501',
      '-c',
      'feat-500-metrics',
      '-s',
      'high',
      '-d',
      dir
    ]);
    expect(createOut.join('\n')).toContain('Logged finding F-001');

    const createOut2 = await captureCli(['finding', 'Stale cache key', '-d', dir]);
    expect(createOut2.join('\n')).toContain('Logged finding F-002');

    // 2. `rc finding close <F-ID>`
    const closeOut = await captureCli([
      'finding',
      'close',
      'F-001',
      '--status',
      'wontfix',
      '--by',
      'PR #505',
      '--note',
      'Handled upstream',
      '-d',
      dir
    ]);
    expect(closeOut.join('\n')).toContain('Closed finding F-001 [wontfix]');

    // 3. `rc finding list` with --open, --closed, --all, --json
    const listOpenJson = await captureCli(['finding', 'list', '--open', '--json', '-d', dir]);
    const openParsed = JSON.parse(listOpenJson.join('\n')) as Array<{ id: string; isOpen: boolean }>;
    expect(openParsed.map((r) => r.id)).toEqual(['F-002']);

    const listClosedJson = await captureCli(['finding', 'list', '--closed', '--json', '-d', dir]);
    const closedParsed = JSON.parse(listClosedJson.join('\n')) as Array<{
      id: string;
      status: string;
    }>;
    expect(closedParsed).toHaveLength(1);
    expect(closedParsed[0]?.id).toBe('F-001');
    expect(closedParsed[0]?.status).toBe('wontfix');

    const listAllText = await captureCli(['finding', 'list', '--all', '-d', dir]);
    expect(listAllText.join('\n')).toContain('F-001');
    expect(listAllText.join('\n')).toContain('F-002');

    // 4. `rc status` shows open and closed/archived findings
    const statusOut = await captureCli(['status', '-d', dir]);
    expect(statusOut.join('\n')).toContain('Open findings: 1 (F-002)');
    expect(statusOut.join('\n')).toContain('Closed/archived findings: 1');

    // 5. `rc new -f F-002,F-003` + `rc archive --dry-run` and real `rc archive`
    const createOut3 = await captureCli(['finding', 'Extra open finding', '-d', dir]);
    expect(createOut3.join('\n')).toContain('Logged finding F-003');

    await captureCli(['new', 'bug', '502', 'clear-cache', '-f', 'F-002,F-003', '-d', dir]);
    const changeDir = path.join(dir, 'specs', 'changes', 'bug-502-clear-cache');
    const proposal = await fs.readFile(path.join(changeDir, 'proposal.md'), 'utf8');
    expect(proposal).toContain('- **Resolves Findings**: F-002, F-003');

    const designPath = path.join(changeDir, 'design.md');
    const designRaw = await fs.readFile(designPath, 'utf8');
    await fs.writeFile(designPath, designRaw.replaceAll(': TBD', ': None'), 'utf8');

    const dryArchiveOut = await captureCli([
      'archive',
      'bug-502-clear-cache',
      '--dry-run',
      '-d',
      dir
    ]);
    expect(dryArchiveOut.join('\n')).toContain('[DRY-RUN] archived finding: F-002');
    expect(dryArchiveOut.join('\n')).toContain('[DRY-RUN] archived finding: F-003');

    const archiveOut = await captureCli(['archive', 'bug-502-clear-cache', '-d', dir]);
    expect(archiveOut.join('\n')).toContain('archived finding: F-002');
    expect(archiveOut.join('\n')).toContain('archived finding: F-003');

    // Default `rc finding list` (no open findings left) reports cleanly
    const listDefault = await captureCli(['finding', 'list', '-d', dir]);
    expect(listDefault.join('\n')).toContain('No open findings (3 closed/archived');
  });

  it('does not leak partial change directories on invalid --finding ID', async () => {
    const dir = await makeTempRepo();

    await expect(
      runNewChange({
        rootDir: dir,
        type: 'feat',
        id: '601',
        slug: 'no-leak',
        domain: 'core',
        findings: ['BOGUS']
      })
    ).rejects.toThrow(/Invalid finding ID/);

    const changeDir = path.join(dir, 'specs', 'changes', 'feat-601-no-leak');
    await expect(fs.access(changeDir)).rejects.toThrow();

    // Retrying with a valid finding ID succeeds cleanly
    const retry = await runNewChange({
      rootDir: dir,
      type: 'feat',
      id: '601',
      slug: 'no-leak',
      domain: 'core',
      findings: ['F-001']
    });
    expect(retry.changeId).toBe('feat-601-no-leak');
  });

  it('ignores HTML comments when updating finding metadata and ## Resolution on close', async () => {
    const dir = await makeTempRepo();
    const f1 = await runFinding({ rootDir: dir, title: 'Commented metadata test' });
    const f1Abs = path.join(dir, f1.filePath);

    await fs.writeFile(
      f1Abs,
      [
        '# F-001: Commented metadata test',
        '',
        '<!--',
        '- **Status**: resolved',
        '- **Resolved By**: comment-decoy',
        '## Resolution',
        'Commented decoy resolution',
        '-->',
        '- **Date**: 2026-12-22',
        '- **Severity**: high',
        '- **Status**: open',
        '',
        '## Observation',
        'Real body.',
        ''
      ].join('\n'),
      'utf8'
    );

    const closed = await runCloseFinding({
      rootDir: dir,
      id: 'F-001',
      status: 'resolved',
      by: 'feat-602-comment-safe',
      note: 'Real resolution note.'
    });

    const updated = await fs.readFile(path.join(dir, closed.toPath), 'utf8');
    // Decoy inside HTML comment remains untouched, while real Status & Resolution are updated
    expect(updated).toContain('- **Resolved By**: comment-decoy');
    expect(updated).toContain('- **Status**: resolved\n- **Resolved By**: feat-602-comment-safe');
    expect(updated).toContain('## Resolution\nReal resolution note.');

    const [parsed] = await listFindings(dir);
    expect(parsed).toMatchObject({
      id: 'F-001',
      status: 'resolved',
      isOpen: false,
      archived: true,
      resolvedBy: 'feat-602-comment-safe'
    });
  });

  it('keeps dry-run parity and handles finding archive-target collisions non-blockingly in runArchive', async () => {
    const dir = await makeTempRepo();

    const f1 = await runFinding({ rootDir: dir, title: 'Colliding finding' });
    const f2 = await runFinding({ rootDir: dir, title: 'Clean finding' });

    // Pre-create a colliding file in specs/findings/archive/ with the same filename as open F-001
    const archiveFindingsDir = path.join(dir, 'specs', 'findings', 'archive');
    await fs.mkdir(archiveFindingsDir, { recursive: true });
    await fs.writeFile(
      path.join(archiveFindingsDir, path.basename(f1.filePath)),
      '# F-001: Pre-existing archive copy\n\n- **Status**: resolved\n',
      'utf8'
    );

    // Direct runCloseFinding --dry-run must detect the collision just like a real run
    await expect(
      runCloseFinding({ rootDir: dir, id: 'F-001', dryRun: true })
    ).rejects.toThrow(/Archive target already exists/);

    const change = await runNewChange({
      rootDir: dir,
      type: 'bug',
      id: '603',
      slug: 'collision-resilient',
      domain: 'core',
      findings: ['F-001', 'F-002']
    });
    const changeDir = path.join(dir, 'specs', 'changes', change.changeId);
    const designPath = path.join(changeDir, 'design.md');
    const designRaw = await fs.readFile(designPath, 'utf8');
    await fs.writeFile(designPath, designRaw.replaceAll(': TBD', ': None'), 'utf8');

    // Dry-run archive previews skip for colliding F-001 and archive for F-002
    const dryRes = await runArchive({ rootDir: dir, changeId: change.changeId, dryRun: true });
    expect(dryRes.archivedFindings.map((a) => a.id)).toEqual(['F-002']);
    expect(dryRes.skippedFindings).toEqual([
      expect.objectContaining({ id: 'F-001', reason: 'archive-collision' })
    ]);

    // Real archive matches dry-run, does NOT crash after moving change, and still archives F-002
    const realRes = await runArchive({ rootDir: dir, changeId: change.changeId });
    expect(realRes.postLintOk).toBe(true);
    expect(realRes.archivedFindings.map((a) => a.id)).toEqual(['F-002']);
    expect(realRes.skippedFindings).toEqual([
      expect.objectContaining({ id: 'F-001', reason: 'archive-collision' })
    ]);

    // F-002 was moved to archive/; open F-001 was preserved untouched (not overwritten or deleted)
    await expect(fs.access(path.join(dir, f2.filePath))).rejects.toThrow();
    await expect(
      fs.access(path.join(archiveFindingsDir, path.basename(f2.filePath)))
    ).resolves.toBeUndefined();
    await expect(fs.access(path.join(dir, f1.filePath))).resolves.toBeUndefined();
  });
});
