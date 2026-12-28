import { spawn } from 'node:child_process';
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
 * Directories starting with `_` (e.g. `_legacy/`, `_drafts/`) or `.` are skipped when
 * scanning `specs/domains/` and `specs/changes/` to ease incremental brownfield adoption.
 */
export function isIgnoredSpecDir(name: string): boolean {
  return name.startsWith('_') || name.startsWith('.');
}

/**
 * Query `git check-ignore --stdin -z` for a batch of project-relative paths.
 * Returns a Set of normalized POSIX relative paths ignored by Git.
 * Gracefully returns an empty Set when outside a Git repo or if `git` is unavailable.
 */
export async function getGitIgnoredPaths(
  rootDir: string,
  relPaths: string[]
): Promise<Set<string>> {
  const normalized = [...new Set(relPaths.map((p) => p.replace(/\\/g, '/')).filter(Boolean))];
  if (normalized.length === 0) return new Set();

  return new Promise<Set<string>>((resolve) => {
    let stdout = '';
    let settled = false;
    const done = (result: Set<string>) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const child = spawn('git', ['check-ignore', '--stdin', '-z'], {
      cwd: rootDir,
      stdio: ['pipe', 'pipe', 'ignore']
    });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.on('error', () => done(new Set()));
    child.stdin.on('error', () => {
      // Ignore EPIPE if git exits early (e.g. outside a git repository)
    });
    child.on('close', (code) => {
      // git check-ignore exits 0 when >=1 path is ignored, 1 when none are ignored, 128 on error/non-repo
      if (code !== 0) {
        done(new Set());
        return;
      }
      const ignored = new Set(
        stdout
          .split('\0')
          .filter((entry) => entry.length > 0)
          .map((entry) => entry.replace(/\\/g, '/'))
      );
      done(ignored);
    });

    child.stdin.end(`${normalized.join('\0')}\0`);
  });
}

const REMOVED_TOMBSTONE_REGEX = /\[REMOVED(?:\s+in\s+[^\]]+)?\]|\bREMOVED\b/;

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
 * Extract the parent Spec ID if `id` is a lowercase sub-item (e.g. `SYS-A1b` -> `SYS-A1`).
 */
export function getParentSpecId(id: string): string | undefined {
  const m = id.match(SPEC_ID_REGEX);
  if (!m || !m[4]) return undefined;
  return `${m[1]}-${m[2]}${m[3]}`;
}

/**
 * Resolve a Spec ID against declared specs, allowing lowercase sub-test-items
 * (e.g. `SYS-A1a`, `SYS-A1b`) to match their parent requirement (`SYS-A1`).
 */
export function resolveSpecEntry(
  id: string,
  specById: ReadonlyMap<string, SpecEntry>
): SpecEntry | undefined {
  const exact = specById.get(id);
  if (exact) return exact;
  const parentId = getParentSpecId(id);
  return parentId ? specById.get(parentId) : undefined;
}

export interface SpecDeclarationMatch {
  id: string;
  kind: 'bullet' | 'heading' | 'table';
  headingLevel?: number;
}

/**
 * Shared Spec ID declaration matcher used by both `parseSpecEntries` and `mergeDeltaMarkdown`.
 * Recognizes bullets (`- **SYS-A1**: ...`, `- [L1] **SYS-A1a**: ...`),
 * headings (`### SYS-A1 ...`), and table rows (`| SYS-A1 | ... |`).
 */
export function matchSpecDeclarationLine(trimmedLine: string): SpecDeclarationMatch | undefined {
  const headingMatch = trimmedLine.match(
    /^(#{2,6})\s+(?:\[L[123]\]\s+)?(?:\*\*|`)?([A-Z0-9]{2,4}-[A-Z]\d+[a-z]?)(?:\*\*|`)?(?:\s*[:|—–-]|\s+\[|\s|$)/
  );
  if (headingMatch && headingMatch[1] && headingMatch[2] && SPEC_ID_REGEX.test(headingMatch[2])) {
    return {
      id: headingMatch[2],
      kind: 'heading',
      headingLevel: headingMatch[1].length
    };
  }

  const bulletMatch = trimmedLine.match(
    /^[-*+]\s+(?:\[L[123]\]\s+)?(?:\*\*|`)?([A-Z0-9]{2,4}-[A-Z]\d+[a-z]?)(?:\*\*|`)?(?:\s*[:|—–-]|\s+\[|\s|$)/
  );
  if (bulletMatch && bulletMatch[1] && SPEC_ID_REGEX.test(bulletMatch[1])) {
    return { id: bulletMatch[1], kind: 'bullet' };
  }

  const tableMatch = trimmedLine.match(
    /^\|\s*(?:\[L[123]\]\s+)?(?:\*\*|`)?([A-Z0-9]{2,4}-[A-Z]\d+[a-z]?)(?:\*\*|`)?(?:\s*[:|—–-]|\s+\[|\s|$)/
  );
  if (tableMatch && tableMatch[1] && SPEC_ID_REGEX.test(tableMatch[1])) {
    return { id: tableMatch[1], kind: 'table' };
  }

  return undefined;
}

/**
 * Mask HTML comments (`<!-- ... -->`, single-line and multi-line) while preserving line count
 * so 1-based line numbers remain accurate for lint diagnostics.
 * Tracks fenced code blocks outside comments so literal `<!--` examples inside fences do not
 * hide subsequent Markdown content.
 */
export function maskHtmlComments(lines: string[]): string[] {
  const result: string[] = [];
  let inComment = false;
  let inFence = false;

  for (const raw of lines) {
    if (!inComment && /^\s*```/.test(raw)) {
      inFence = !inFence;
      result.push(raw);
      continue;
    }

    if (inFence) {
      result.push(raw);
      continue;
    }

    let out = '';
    let idx = 0;
    while (idx < raw.length) {
      if (inComment) {
        const closeIdx = raw.indexOf('-->', idx);
        if (closeIdx === -1) {
          idx = raw.length;
          break;
        }
        inComment = false;
        idx = closeIdx + 3;
      } else {
        const openIdx = raw.indexOf('<!--', idx);
        if (openIdx === -1) {
          out += raw.slice(idx);
          break;
        }
        out += raw.slice(idx, openIdx);
        inComment = true;
        idx = openIdx + 4;
      }
    }

    result.push(out);
  }

  return result;
}

/**
 * Detect OpenSpec-style `### Requirement:` headings that bypass rc-flow's permanent Spec ID format.
 * Ignores headings inside HTML comments.
 */
export function findLegacyRequirementHeadings(
  content: string
): Array<{ line: number; text: string }> {
  const hits: Array<{ line: number; text: string }> = [];
  const visibleLines = maskHtmlComments(content.split(/\r?\n/));

  for (let i = 0; i < visibleLines.length; i++) {
    const trimmed = visibleLines[i]?.trim() ?? '';
    if (/^#{2,6}\s+Requirement\b/i.test(trimmed)) {
      hits.push({ line: i + 1, text: trimmed });
    }
  }

  return hits;
}

/**
 * Parse Spec ID declarations in a `spec.md` file.
 * Recognizes bullet items (`- **SYS-A1**: ...`, `- \`SYS-A1b\`: ...`),
 * headings (`### SYS-A1 ...`), and table rows (`| SYS-A1 | ... |`).
 * Ignores declarations inside single-line or multi-line HTML comments.
 */
export function parseSpecEntries(content: string, filePath: string): SpecEntry[] {
  const entries: SpecEntry[] = [];
  const visibleLines = maskHtmlComments(content.split(/\r?\n/));

  for (let i = 0; i < visibleLines.length; i++) {
    const trimmed = visibleLines[i]?.trim() ?? '';
    if (!trimmed) continue;

    const declMatch = matchSpecDeclarationLine(trimmed);
    if (!declMatch) continue;

    const id = declMatch.id;
    const code = id.split('-')[0] ?? '';
    const removed = REMOVED_TOMBSTONE_REGEX.test(trimmed);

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
 *   - [L1] `SYS-A1`: Unit test verifying ...
 *   | SYS-A1 | L1 | Unit test ... |
 * Ignores examples inside single-line or multi-line HTML comments.
 */
export function parseTestPlanEntries(content: string, filePath: string): TestPlanEntry[] {
  const entries: TestPlanEntry[] = [];
  const visibleLines = maskHtmlComments(content.split(/\r?\n/));

  for (let i = 0; i < visibleLines.length; i++) {
    const trimmed = visibleLines[i]?.trim() ?? '';
    if (!trimmed) continue;

    const tierMatch = trimmed.match(/\b(L[123])\b/);
    if (!tierMatch || !tierMatch[1]) continue;

    const ids = [...trimmed.matchAll(SPEC_ID_EXTRACT_REGEX)]
      .map((m) => m[1])
      .filter((v): v is string => typeof v === 'string' && SPEC_ID_REGEX.test(v));

    if (ids.length === 0) continue;

    const removed = REMOVED_TOMBSTONE_REGEX.test(trimmed);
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
 * Extract `# Covers: SYS-A1, SYS-A2` / `// Covers: SYS-A1` annotations from source/test content.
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
        'dist-evals/**',
        '.git/**',
        '.venv/**',
        'venv/**',
        '__pycache__/**',
        '.tox/**',
        'target/**',
        'build/**',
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

const MIGRATION_PLACEHOLDER_REGEX =
  /^(?:[-*+]\s+)?(?:\*\*[^*]+\*\*\s*:\s*)?\[?(?:TBD|TODO)\]?(?:\s*[:—–-].*)?$/i;

/**
 * Check whether a `design.md` contains a non-empty `## Migration & Compatibility` section
 * with no unresolved `TBD`/`TODO` placeholders.
 */
export function hasValidMigrationSection(content: string): {
  present: boolean;
  nonEmpty: boolean;
} {
  const visibleLines = maskHtmlComments(content.split(/\r?\n/));
  const headingIdx = visibleLines.findIndex((l) => /^##\s+Migration\b/i.test(l.trim()));
  if (headingIdx === -1) {
    return { present: false, nonEmpty: false };
  }

  const bodyLines: string[] = [];
  for (let i = headingIdx + 1; i < visibleLines.length; i++) {
    const l = visibleLines[i]?.trim() ?? '';
    if (/^##\s+/.test(l)) break;
    if (!l) continue;
    bodyLines.push(l);
  }

  if (bodyLines.length === 0) {
    return { present: true, nonEmpty: false };
  }

  const hasUnresolvedPlaceholder = bodyLines.some((l) => MIGRATION_PLACEHOLDER_REGEX.test(l));
  return { present: true, nonEmpty: !hasUnresolvedPlaceholder };
}

/**
 * Check `tasks.md` for unchecked/checked task items and ensure each task specifies an L1/L2/L3 tier.
 */
export function parseTasksFile(content: string): {
  total: number;
  completed: number;
  missingTierLines: number[];
} {
  const visibleLines = maskHtmlComments(content.split(/\r?\n/));
  let total = 0;
  let completed = 0;
  const missingTierLines: number[] = [];

  for (let i = 0; i < visibleLines.length; i++) {
    const trimmed = visibleLines[i]?.trim() ?? '';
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

interface SpecBlock {
  id: string;
  kind: SpecDeclarationMatch['kind'];
  start: number;
  end: number; // inclusive
  lines: string[];
  section: 'ADDED' | 'MODIFIED' | 'REMOVED' | 'OTHER';
}

function getIndentWidth(line: string): number {
  let count = 0;
  for (const ch of line) {
    if (ch === ' ') count++;
    else if (ch === '\t') count += 2;
    else break;
  }
  return count;
}

function extractSpecBlocks(lines: string[]): SpecBlock[] {
  const visibleLines = maskHtmlComments(lines);
  const blocks: SpecBlock[] = [];
  let currentSection: SpecBlock['section'] = 'OTHER';
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i] ?? '';
    const visibleTrimmed = visibleLines[i]?.trim() ?? '';

    if (/^##\s+ADDED\b/i.test(visibleTrimmed)) {
      currentSection = 'ADDED';
      i++;
      continue;
    }
    if (/^##\s+MODIFIED\b/i.test(visibleTrimmed)) {
      currentSection = 'MODIFIED';
      i++;
      continue;
    }
    if (/^##\s+REMOVED\b/i.test(visibleTrimmed)) {
      currentSection = 'REMOVED';
      i++;
      continue;
    }

    const decl = visibleTrimmed ? matchSpecDeclarationLine(visibleTrimmed) : undefined;
    if (!decl) {
      if (/^#{1,2}\s+/.test(visibleTrimmed)) {
        currentSection = 'OTHER';
      }
      i++;
      continue;
    }

    const start = i;
    let end = i;

    if (decl.kind === 'table') {
      // Markdown table rows are single-line entries.
      end = i;
    } else if (decl.kind === 'bullet') {
      const baseIndent = getIndentWidth(rawLine);
      let inCodeFence = false;
      let j = i + 1;
      while (j < lines.length) {
        const nextRaw = lines[j] ?? '';
        const nextVisible = visibleLines[j] ?? '';
        const nextTrimmed = nextRaw.trim();
        const nextVisibleTrimmed = nextVisible.trim();

        if (/^<!--\s*Merged from\b/.test(nextTrimmed)) break;

        if (!inCodeFence && !nextVisibleTrimmed) {
          // Skip blank lines and HTML comments only if followed by an indented continuation line.
          let k = j + 1;
          while (k < lines.length && !(visibleLines[k]?.trim())) k++;
          const lookahead = visibleLines[k];
          if (
            lookahead !== undefined &&
            getIndentWidth(lookahead) > baseIndent &&
            !matchSpecDeclarationLine(lookahead.trim())
          ) {
            j++;
            continue;
          }
          break;
        }

        if (/^```/.test(nextVisibleTrimmed)) {
          if (inCodeFence) {
            inCodeFence = false;
            end = j;
            j++;
            continue;
          }
          if (getIndentWidth(nextRaw) > baseIndent) {
            inCodeFence = true;
            end = j;
            j++;
            continue;
          }
          break;
        }

        if (inCodeFence) {
          end = j;
          j++;
          continue;
        }

        if (getIndentWidth(nextRaw) <= baseIndent) break;
        if (matchSpecDeclarationLine(nextVisibleTrimmed)) break;
        if (/^#{1,6}\s+/.test(nextVisibleTrimmed)) break;

        end = j;
        j++;
      }
    } else if (decl.kind === 'heading') {
      const level = decl.headingLevel ?? 3;
      let inCodeFence = false;
      let j = i + 1;
      while (j < lines.length) {
        const nextRaw = lines[j] ?? '';
        const nextTrimmed = nextRaw.trim();
        const nextVisibleTrimmed = visibleLines[j]?.trim() ?? '';

        if (/^<!--\s*Merged from\b/.test(nextTrimmed)) break;

        if (/^```/.test(nextVisibleTrimmed)) {
          inCodeFence = !inCodeFence;
          end = j;
          j++;
          continue;
        }

        if (inCodeFence) {
          end = j;
          j++;
          continue;
        }

        if (!nextVisibleTrimmed) {
          j++;
          continue;
        }

        const nextHeading = nextVisibleTrimmed.match(/^(#{1,6})\s+/);
        if (nextHeading && nextHeading[1] && nextHeading[1].length <= level) break;
        if (matchSpecDeclarationLine(nextVisibleTrimmed)) break;

        end = j;
        j++;
      }
    }

    blocks.push({
      id: decl.id,
      kind: decl.kind,
      start,
      end,
      lines: lines.slice(start, end + 1),
      section: currentSection
    });

    i = end + 1;
  }

  return blocks;
}

function markBlockRemoved(block: SpecBlock, changeId: string): string[] {
  const [firstLine = '', ...rest] = block.lines;
  if (/\[REMOVED(?:\s+in\s+[^\]]+)?\]/.test(firstLine)) {
    return block.lines;
  }

  let markedFirst: string;
  if (block.kind === 'table' && firstLine.trimEnd().endsWith('|')) {
    const trimmedEnd = firstLine.trimEnd();
    markedFirst = `${trimmedEnd.slice(0, -1).trimEnd()} [REMOVED in ${changeId}] |`;
  } else {
    markedFirst = `${firstLine.trimEnd()} [REMOVED in ${changeId}]`;
  }

  return [markedFirst, ...rest];
}

function extractPurposeSection(lines: string[]): string[] | undefined {
  const startIdx = lines.findIndex((l) => /^##\s+Purpose\b/i.test(l.trim()));
  if (startIdx === -1) return undefined;

  const rawBody: string[] = [];
  for (let i = startIdx + 1; i < lines.length; i++) {
    const raw = lines[i] ?? '';
    if (/^##\s+/.test(raw.trim())) break;
    rawBody.push(raw);
  }

  const stripped = rawBody
    .join('\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/);

  let first = 0;
  while (first < stripped.length && !(stripped[first]?.trim())) first++;
  let last = stripped.length - 1;
  while (last >= first && !(stripped[last]?.trim())) last--;
  if (first > last) return undefined;

  return stripped.slice(first, last + 1);
}

/**
 * Merge a delta spec.md or test.md into a domain baseline file using block-aware merging.
 * Rules:
 * - Promotes a non-empty `## Purpose` section from delta into a baseline that lacks one
 *   (existing domain `## Purpose` sections are preserved untouched).
 * - Supports bullets (with indented continuations), headings (`### SPEC-ID` + body), and tables.
 * - Replaces existing Spec ID blocks in-place without leaving stale trailing lines.
 * - Marks REMOVED entries in-place rather than deleting them (permanent tombstones).
 * - Appends genuinely new Spec ID blocks cleanly under a merge marker.
 */
export function mergeDeltaMarkdown(baseContent: string, deltaContent: string, changeId: string): string {
  const baseLines = baseContent.trimEnd().split(/\r?\n/);
  const deltaLines = deltaContent.split(/\r?\n/);

  const baseHasPurpose = baseLines.some((l) => /^##\s+Purpose\b/i.test(l.trim()));
  const deltaPurpose = baseHasPurpose ? undefined : extractPurposeSection(deltaLines);

  const baseBlocks = extractSpecBlocks(baseLines);
  const baseBlockById = new Map<string, SpecBlock>();
  const baseBlockByStart = new Map<number, SpecBlock>();
  for (const b of baseBlocks) {
    baseBlockById.set(b.id, b);
    baseBlockByStart.set(b.start, b);
  }

  const deltaBlocks = extractSpecBlocks(deltaLines);
  const replacementsById = new Map<string, string[]>();
  const additionsById = new Map<string, SpecBlock>();

  for (const block of deltaBlocks) {
    const normalizedLines =
      block.section === 'REMOVED' ? markBlockRemoved(block, changeId) : block.lines;

    if (baseBlockById.has(block.id)) {
      replacementsById.set(block.id, normalizedLines);
    } else {
      additionsById.set(block.id, { ...block, lines: normalizedLines });
    }
  }

  const outputLines: string[] = [];
  for (let i = 0; i < baseLines.length; i++) {
    const block = baseBlockByStart.get(i);
    if (block && replacementsById.has(block.id)) {
      outputLines.push(...(replacementsById.get(block.id) ?? block.lines));
      i = block.end;
    } else {
      outputLines.push(baseLines[i] ?? '');
    }
  }

  if (deltaPurpose && deltaPurpose.length > 0) {
    const h1Idx = outputLines.findIndex((l) => /^#\s+/.test(l.trim()));
    if (h1Idx !== -1) {
      const insertLines = ['', '## Purpose', ...deltaPurpose];
      if (h1Idx + 1 < outputLines.length && outputLines[h1Idx + 1]?.trim() !== '') {
        insertLines.push('');
      }
      outputLines.splice(h1Idx + 1, 0, ...insertLines);
    } else {
      outputLines.unshift('## Purpose', ...deltaPurpose, '');
    }
  }

  if (additionsById.size > 0) {
    outputLines.push('', `<!-- Merged from ${changeId} -->`);
    let prevWasHeading = false;
    let isFirstAddition = true;
    for (const added of additionsById.values()) {
      if (!isFirstAddition && (added.kind === 'heading' || prevWasHeading)) {
        outputLines.push('');
      }
      outputLines.push(...added.lines);
      prevWasHeading = added.kind === 'heading';
      isFirstAddition = false;
    }
  }

  return `${outputLines.join('\n').trimEnd()}\n`;
}
