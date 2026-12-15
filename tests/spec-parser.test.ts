import { describe, expect, it } from 'vitest';
import {
  extractCoversFromContent,
  hasValidMigrationSection,
  mergeDeltaMarkdown,
  parseDomainRegistry,
  parseSpecEntries,
  parseTasksFile,
  parseTestPlanEntries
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

  it('validates Migration & Compatibility section presence and non-emptiness', () => {
    expect(hasValidMigrationSection('# Design\n## Contracts\nfoo')).toEqual({
      present: false,
      nonEmpty: false
    });
    expect(hasValidMigrationSection('## Migration & Compatibility\n<!-- comment only -->')).toEqual({
      present: true,
      nonEmpty: false
    });
    expect(hasValidMigrationSection('## Migration & Compatibility\n- None')).toEqual({
      present: true,
      nonEmpty: true
    });
  });

  it('merges delta spec into domain baseline while preserving REMOVED tombstones', () => {
    const base = [
      '# core: Specification',
      '- **CORE-A1**: Original behavior',
      '- **CORE-A2**: Deprecated behavior'
    ].join('\n');

    const delta = [
      '## ADDED',
      '- **CORE-A3**: New behavior',
      '## MODIFIED',
      '- **CORE-A1**: Updated behavior',
      '## REMOVED',
      '- **CORE-A2**: Deprecated behavior'
    ].join('\n');

    const merged = mergeDeltaMarkdown(base, delta, 'feat-42-update');
    expect(merged).toContain('- **CORE-A1**: Updated behavior');
    expect(merged).toContain('- **CORE-A2**: Deprecated behavior [REMOVED in feat-42-update]');
    expect(merged).toContain('- **CORE-A3**: New behavior');
  });
});
