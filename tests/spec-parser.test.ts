import { describe, expect, it } from 'vitest';
import {
  CHANGE_DIR_REGEX,
  formatIssueRef,
  normalizeIssueId,
  parseChangeId
} from '../src/core/spec-schema.js';
import {
  extractCoversFromContent,
  getParentSpecId,
  hasValidMigrationSection,
  mergeDeltaMarkdown,
  parseDomainRegistry,
  parseSpecEntries,
  parseTasksFile,
  parseTestPlanEntries,
  resolveSpecEntry
} from '../src/core/spec-parser.js';

describe('spec-parser', () => {
  it('parses valid capability codes and flags invalid ones in specs/README.md', () => {
    const md = [
      '| Code | Domain | Description |',
      '| :--- | :--- | :--- |',
      '| `LOT` | `lot-control` | Lot tracking |',
      '| `INF` | `inference` | AI inference gateway |',
      '| `TOOLONG` | `bad` | Invalid 7-char code |'
    ].join('\n');

    const res = parseDomainRegistry(md);
    expect(res.entries.map((e) => e.code)).toEqual(['LOT', 'INF']);
    expect(res.invalidCodes).toEqual([{ code: 'TOOLONG', line: 5 }]);
  });

  it('extracts Spec IDs including sub-clauses and REMOVED tombstones', () => {
    const spec = [
      '# Spec',
      '- **LOT-A1**: System must validate lot ID.',
      '- `LOT-A1b`: Sub-clause for batch IDs.',
      '- **LOT-A2** [REMOVED]: Legacy CSV import.'
    ].join('\n');

    const entries = parseSpecEntries(spec, 'specs/domains/lot/spec.md');
    expect(entries.map((e) => ({ id: e.id, removed: e.removed }))).toEqual([
      { id: 'LOT-A1', removed: false },
      { id: 'LOT-A1b', removed: false },
      { id: 'LOT-A2', removed: true }
    ]);
  });

  it('extracts multi-language Covers annotations', () => {
    const content = [
      '# Covers: LOT-A1, LOT-A1b',
      '// Covers: INF-B2',
      '/* Covers: K8S-C10a */'
    ].join('\n');

    const refs = extractCoversFromContent(content, 'tests/example.test.ts');
    expect(refs.map((r) => r.id)).toEqual(['LOT-A1', 'LOT-A1b', 'INF-B2', 'K8S-C10a']);
  });

  it('parses L1/L2/L3 test plan entries and validates tasks tier tags', () => {
    const testMd = [
      '- [L1] **LOT-A1**: Unit test for lot validation',
      '| LOT-A1b | L2 | API integration test |'
    ].join('\n');
    const tests = parseTestPlanEntries(testMd, 'test.md');
    expect(tests.map((t) => `${t.id}:${t.tier}`)).toEqual(['LOT-A1:L1', 'LOT-A1b:L2']);

    const tasksMd = [
      '- [x] [L1] Add unit test',
      '- [ ] Missing tier tag here',
      '- [ ] [L2] Verify in K8s'
    ].join('\n');
    const tasks = parseTasksFile(tasksMd);
    expect(tasks.total).toBe(3);
    expect(tasks.completed).toBe(1);
    expect(tasks.missingTierLines).toEqual([2]);
  });

  it('validates Migration & Compatibility section presence, non-emptiness, and TBD/TODO rejection', () => {
    expect(hasValidMigrationSection('# Design\n## Contracts\nfoo')).toEqual({
      present: false,
      nonEmpty: false
    });
    expect(hasValidMigrationSection('## Migration & Compatibility\n<!-- comment only -->')).toEqual({
      present: true,
      nonEmpty: false
    });
    expect(
      hasValidMigrationSection(
        '## Migration & Compatibility\n- **Database / Schema Migration**: TBD\n- **API**: None'
      )
    ).toEqual({
      present: true,
      nonEmpty: false
    });
    expect(
      hasValidMigrationSection('## Migration & Compatibility\n- **Database**: TODO: fill later')
    ).toEqual({
      present: true,
      nonEmpty: false
    });
    expect(hasValidMigrationSection('## Migration & Compatibility\n- None')).toEqual({
      present: true,
      nonEmpty: true
    });
  });

  it('resolves lowercase sub-test-items upward to parent requirement without cross-matching siblings', () => {
    const entries = parseSpecEntries(
      '- **LOT-A1**: Create lot\n- **LOT-A2a**: Existing sub-clause\n',
      'spec.md'
    );
    const map = new Map(entries.map((e) => [e.id, e]));

    expect(getParentSpecId('LOT-A1')).toBeUndefined();
    expect(getParentSpecId('LOT-A1b')).toBe('LOT-A1');
    expect(resolveSpecEntry('LOT-A1a', map)?.id).toBe('LOT-A1');
    expect(resolveSpecEntry('LOT-A2a', map)?.id).toBe('LOT-A2a');
    expect(resolveSpecEntry('LOT-A2b', map)).toBeUndefined();
  });

  it('merges delta spec into domain baseline while preserving multi-line blocks, headings, and REMOVED tombstones', () => {
    const base = [
      '# core: Specification',
      '',
      '### CORE-A1: Original heading spec',
      'Old line 1',
      'Old line 2',
      '',
      '- **CORE-A2**: Deprecated behavior',
      '  Old bullet detail'
    ].join('\n');

    const delta = [
      '## ADDED',
      '### CORE-A3: New heading spec',
      '- Given input X',
      '- Then return Y',
      '',
      '- **CORE-A4**: New multi-line bullet',
      '  - Sub-clause 1',
      '  - Sub-clause 2',
      '',
      '## MODIFIED',
      '### CORE-A1: Updated heading spec',
      'New single line only',
      '',
      '## REMOVED',
      '- **CORE-A2**: Deprecated behavior',
      '  Replaced by CORE-A3'
    ].join('\n');

    const merged = mergeDeltaMarkdown(base, delta, 'feat-42-update');
    expect(merged).toContain('### CORE-A1: Updated heading spec\nNew single line only');
    expect(merged).not.toContain('Old line 1');
    expect(merged).not.toContain('Old line 2');
    expect(merged).toContain(
      '- **CORE-A2**: Deprecated behavior [REMOVED in feat-42-update]\n  Replaced by CORE-A3'
    );
    expect(merged).not.toContain('Old bullet detail');
    expect(merged).toContain('### CORE-A3: New heading spec\n- Given input X\n- Then return Y');
    expect(merged).toContain('- **CORE-A4**: New multi-line bullet\n  - Sub-clause 1\n  - Sub-clause 2');
  });

  it('normalizes and formats numeric issues and hyphenated ticket keys, and parses change IDs including test type', () => {
    expect(normalizeIssueId('#101')).toBe('101');
    expect(normalizeIssueId('  AIAVI-123  ')).toBe('AIAVI-123');
    expect(normalizeIssueId('---')).toBe('');

    expect(formatIssueRef('101')).toBe('#101');
    expect(formatIssueRef('#101')).toBe('#101');
    expect(formatIssueRef('AIAVI-123')).toBe('AIAVI-123');
    expect(formatIssueRef('#AIAVI-123')).toBe('AIAVI-123');

    expect(parseChangeId('feat-101-2-factor-auth')).toEqual({
      type: 'feat',
      issueId: '101',
      slug: '2-factor-auth'
    });
    expect(parseChangeId('test-AIAVI-123-add-retry-suite')).toEqual({
      type: 'test',
      issueId: 'AIAVI-123',
      slug: 'add-retry-suite'
    });
    expect(CHANGE_DIR_REGEX.test('test-AIAVI-123-add-retry-suite')).toBe(true);
    expect(CHANGE_DIR_REGEX.test('test-only-AIAVI-123-slug')).toBe(false);
  });
});
