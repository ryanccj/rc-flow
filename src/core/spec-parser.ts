import fs from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'tinyglobby';
import yaml from 'yaml';
import {
  CAPABILITY_CODE_REGEX,
  COVERS_LINE_REGEX,
  SPEC_ID_EXTRACT_REGEX,
  SPEC_ID_REGEX,
  SkillFrontmatterSchema,
  type CoverReference,
  type DomainRegistryEntry,
  type SpecEntry,
  type TestPlanEntry,
  type TestTier
} from './spec-schema.js';

export async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Parse `specs/README.md` domain registry table.
 * Expected Markdown table row: | CODE | domain-slug | Description |
 */
export function parseDomainRegistry(content: string): {
  entries: DomainRegistryEntry[];
  invalidCodes: Array<{ code: string; line: number }>;
} {
  const entries: DomainRegistryEntry[] = [];
  const invalidCodes: Array<{ code: string; line: number }> = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]?.trim() ?? '';
    if (!line.startsWith('|') || !line.endsWith('|')) continue;
    const cols = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim().replace(/^`|`$/g, ''));

    if (cols.length < 2) continue;
    const [col0, col1, col2 = ''] = cols;
    if (!col0 || !col1) continue;
    // Skip header and separator rows
    if (/^[-:\s]+$/.test(col0)) continue;
    if (col0.toLowerCase() === 'code' && col1.toLowerCase().includes('domain')) continue;

    if (!CAPABILITY_CODE_REGEX.test(col0)) {
      invalidCodes.push({ code: col0, line: i + 1 });
      continue;
    }

    entries.push({
      code: col0,
      domain: col1,
      description: col2
    });
  }

  return { entries, invalidCodes };
}

/**
 * Parse Spec ID declarations in a `spec.md` file.
 * Recognizes bullet items (`- **LOT-A1**: ...`, `- \`LOT-A1b\`: ...`),
 * headings (`### LOT-A1 ...`), and table rows (`| LOT-A1 | ... |`).
 */
export function parseSpecEntries(content: string, filePath: string): SpecEntry[] {
  const entries: SpecEntry[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] ?? '';
    const trimmed = raw.trim();
    if (!trimmed) continue;

    // Match declaration patterns at the beginning of a bullet, heading, or table cell
    const declMatch = trimmed.match(
      /^(?:[-*+]\s+|#{2,6}\s+|\|\s*)(?:\*\*|`)?([A-Z0-9]{2,4}-[A-Z]\d+[a-z]?)(?:\*\*|`)?(?:\s*[:|—–-]|\s+\[|\s|$)/
    );
    if (!declMatch || !declMatch[1]) continue;

    const id = declMatch[1];
    if (!SPEC_ID_REGEX.test(id)) continue;
    const code = id.split('-')[0] ?? '';
    const removed = /\[REMOVED\]|\bREMOVED\b/i.test(trimmed);

    entries.push({
      id,
      code,
      file: filePath,
      line: i + 1,
      removed,
      text: trimmed
    });
  }

  return entries;
}

/**
 * Parse L1/L2/L3 test items in a `test.md` file.
 * Supports lines like:
 *   - [L1] `LOT-A1`: Unit test verifying ...
 *   | LOT-A1 | L1 | Unit test ... |
 */
export function parseTestPlanEntries(content: string, filePath: string): TestPlanEntry[] {
  const entries: TestPlanEntry[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] ?? '';
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const tierMatch = trimmed.match(/\b(L[123])\b/);
    if (!tierMatch || !tierMatch[1]) continue;

    const ids = [...trimmed.matchAll(SPEC_ID_EXTRACT_REGEX)]
      .map((m) => m[1])
      .filter((v): v is string => typeof v === 'string' && SPEC_ID_REGEX.test(v));

    if (ids.length === 0) continue;

    const removed = /\[REMOVED\]|\bREMOVED\b/i.test(trimmed);
    const tier = tierMatch[1] as TestTier;

    for (const id of ids) {
      entries.push({
        id,
        tier,
        file: filePath,
        line: i + 1,
        removed,
        text: trimmed
      });
    }
  }

  return entries;
}

/**
 * Extract `# Covers: LOT-A1, LOT-A2` / `// Covers: LOT-A1` annotations from source/test content.
 */
export function extractCoversFromContent(content: string, filePath: string): CoverReference[] {
  const refs: CoverReference[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    COVERS_LINE_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = COVERS_LINE_REGEX.exec(line)) !== null) {
      const payload = match[1] ?? '';
      const ids = [...payload.matchAll(SPEC_ID_EXTRACT_REGEX)]
        .map((m) => m[1])
        .filter((v): v is string => typeof v === 'string' && SPEC_ID_REGEX.test(v));
      for (const id of ids) {
        refs.push({ id, file: filePath, line: i + 1 });
      }
    }
  }

  return refs;
}

/**
 * Scan repository test/source files for Covers annotations.
 */
export async function scanCoversInProject(rootDir: string): Promise<CoverReference[]> {
  const files = await glob(
    [
      '**/*.{test,spec}.{ts,tsx,js,jsx,mjs,cjs,py,go,rs}',
      '**/test_*.py',
      '**/*_test.{go,py,rs}',
      'tests/**/*.{ts,tsx,js,jsx,py,go,rs,sh}',
      'test/**/*.{ts,tsx,js,jsx,py,go,rs,sh}'
    ],
    {
      cwd: rootDir,
      ignore: [
        'node_modules/**',
        'dist/**',
        '.git/**',
        'references/**',
        'evals/fixtures/**',
        'specs/**'
      ],
      onlyFiles: true
    }
  );

  const uniqueFiles = [...new Set(files)].sort();
  const refs: CoverReference[] = [];

  for (const rel of uniqueFiles) {
    const abs = path.join(rootDir, rel);
    const content = await fs.readFile(abs, 'utf8');
    refs.push(...extractCoversFromContent(content, rel));
  }

  return refs;
}

/**
 * Check whether a `design.md` contains a non-empty `## Migration & Compatibility` section.
 */
export function hasValidMigrationSection(content: string): {
  present: boolean;
  nonEmpty: boolean;
} {
  const lines = content.split(/\r?\n/);
  const headingIdx = lines.findIndex((l) => /^##\s+Migration\b/i.test(l.trim()));
  if (headingIdx === -1) {
    return { present: false, nonEmpty: false };
  }

  const bodyLines: string[] = [];
  for (let i = headingIdx + 1; i < lines.length; i++) {
    const l = lines[i]?.trim() ?? '';
    if (/^##\s+/.test(l)) break;
    if (!l || l.startsWith('<!--')) continue;
    bodyLines.push(l);
  }

  return { present: true, nonEmpty: bodyLines.length > 0 };
}

/**
 * Check `tasks.md` for unchecked/checked task items and ensure each task specifies an L1/L2/L3 tier.
 */
export function parseTasksFile(content: string): {
  total: number;
  completed: number;
  missingTierLines: number[];
} {
  const lines = content.split(/\r?\n/);
  let total = 0;
  let completed = 0;
  const missingTierLines: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]?.trim() ?? '';
    const m = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (!m) continue;
    total++;
    if (m[1]?.toLowerCase() === 'x') completed++;
    const text = m[2] ?? '';
    if (!/\bL[123]\b/.test(text) && !/\bN\/A\b/i.test(text)) {
      missingTierLines.push(i + 1);
    }
  }

  return { total, completed, missingTierLines };
}

/**
 * Parse and validate YAML frontmatter of a SKILL.md file.
 */
export function parseSkillFrontmatter(content: string): {
  valid: boolean;
  data?: ReturnType<typeof SkillFrontmatterSchema.parse>;
  error?: string;
  body: string;
} {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match || !match[1]) {
    return { valid: false, error: 'Missing YAML frontmatter delimited by ---', body: content };
  }

  try {
    const raw = yaml.parse(match[1]);
    const parsed = SkillFrontmatterSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        valid: false,
        error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        body: match[2] ?? ''
      };
    }
    return { valid: true, data: parsed.data, body: match[2] ?? '' };
  } catch (err) {
    return {
      valid: false,
      error: `Invalid YAML frontmatter: ${err instanceof Error ? err.message : String(err)}`,
      body: match[2] ?? ''
    };
  }
}

/**
 * Merge a delta spec.md or test.md into a domain baseline file.
 * Rules:
 * - Preserves existing lines; updates matching Spec ID lines in-place.
 * - Marks REMOVED entries in-place rather than deleting them (permanent tombstones).
 * - Appends genuinely new Spec ID entries under an appropriate section.
 */
export function mergeDeltaMarkdown(baseContent: string, deltaContent: string, changeId: string): string {
  const baseLines = baseContent.trimEnd().split(/\r?\n/);
  const deltaLines = deltaContent.split(/\r?\n/);

  const baseIdToIdx = new Map<string, number>();
  for (let i = 0; i < baseLines.length; i++) {
    const trimmed = baseLines[i]?.trim() ?? '';
    const m = trimmed.match(
      /^(?:[-*+]\s+|\|\s*)(?:\[L[123]\]\s+)?(?:\*\*|`)?([A-Z0-9]{2,4}-[A-Z]\d+[a-z]?)(?:\*\*|`)?/
    );
    if (m && m[1] && SPEC_ID_REGEX.test(m[1])) {
      baseIdToIdx.set(m[1], i);
    }
  }

  const additions: string[] = [];
  let currentSection: 'ADDED' | 'MODIFIED' | 'REMOVED' | 'OTHER' = 'OTHER';

  for (const rawLine of deltaLines) {
    const trimmed = rawLine.trim();
    if (/^##\s+ADDED\b/i.test(trimmed)) {
      currentSection = 'ADDED';
      continue;
    }
    if (/^##\s+MODIFIED\b/i.test(trimmed)) {
      currentSection = 'MODIFIED';
      continue;
    }
    if (/^##\s+REMOVED\b/i.test(trimmed)) {
      currentSection = 'REMOVED';
      continue;
    }
    if (/^#{1,2}\s+/.test(trimmed)) {
      currentSection = 'OTHER';
      continue;
    }

    const m = trimmed.match(
      /^(?:[-*+]\s+|\|\s*)(?:\[L[123]\]\s+)?(?:\*\*|`)?([A-Z0-9]{2,4}-[A-Z]\d+[a-z]?)(?:\*\*|`)?/
    );
    if (!m || !m[1] || !SPEC_ID_REGEX.test(m[1])) continue;

    const id = m[1];
    let normalizedLine = rawLine;
    if (currentSection === 'REMOVED' && !/\[REMOVED\]/i.test(rawLine)) {
      normalizedLine = `${rawLine.trimEnd()} [REMOVED in ${changeId}]`;
    }

    const existingIdx = baseIdToIdx.get(id);
    if (existingIdx !== undefined) {
      baseLines[existingIdx] = normalizedLine;
    } else {
      additions.push(normalizedLine);
    }
  }

  if (additions.length > 0) {
    baseLines.push('', `<!-- Merged from ${changeId} -->`, ...additions);
  }

  return `${baseLines.join('\n').trimEnd()}\n`;
}
