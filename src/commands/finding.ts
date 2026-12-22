import fs from 'node:fs/promises';
import path from 'node:path';
import { maskHtmlComments, pathExists } from '../core/spec-parser.js';
import { formatIssueRef } from '../core/spec-schema.js';

export const FINDING_STATUSES = ['open', 'resolved', 'wontfix', 'superseded'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

export const CLOSED_FINDING_STATUSES = ['resolved', 'wontfix', 'superseded'] as const;
export type ClosedFindingStatus = (typeof CLOSED_FINDING_STATUSES)[number];

export interface FindingRecord {
  id: string;
  numericId: number;
  title: string;
  status: FindingStatus;
  isOpen: boolean;
  archived: boolean;
  fileName: string;
  filePath: string;
  date?: string;
  severity?: string;
  issue?: string;
  discoveredDuring?: string;
  resolvedBy?: string;
  resolvedDate?: string;
}

export interface ListFindingsOptions {
  filter?: 'open' | 'closed' | 'all';
}

export interface FindingOptions {
  rootDir: string;
  title: string;
  issue?: string;
  changeId?: string;
  severity?: 'low' | 'medium' | 'high';
}

export interface CloseFindingOptions {
  rootDir: string;
  id: string;
  status?: ClosedFindingStatus;
  by?: string;
  note?: string;
  force?: boolean;
  dryRun?: boolean;
}

export interface CloseFindingResult {
  id: string;
  status: ClosedFindingStatus;
  resolvedBy: string;
  resolvedDate: string;
  fromPath: string;
  toPath: string;
  moved: boolean;
  dryRun: boolean;
}

const FINDING_FILENAME_REGEX = /^F-(\d+)(?:-|\.md$)/i;
const PLACEHOLDER_VALUE_REGEX = /^(?:none|n\/a|tbd|todo|-+)$/i;

function slugifyTitle(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function listMarkdownFiles(dir: string): Promise<string[]> {
  if (!(await pathExists(dir))) return [];
  return (await fs.readdir(dir, { withFileTypes: true }))
    .filter((d) => d.isFile() && d.name.endsWith('.md'))
    .map((d) => d.name)
    .sort();
}

/**
 * Normalize a finding identifier such as `F-001`, `f-001`, `f-1`, or `1` into `F-001`.
 * Returns `undefined` when the input is not a valid positive finding identifier.
 */
export function normalizeFindingId(raw: string): string | undefined {
  const cleaned = raw.trim().replace(/^[`*]+|[`*]+$/g, '').trim();
  const match = cleaned.match(/^(?:[fF]-)?(\d+)$/);
  if (!match || !match[1]) return undefined;
  const num = Number.parseInt(match[1], 10);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return `F-${String(num).padStart(3, '0')}`;
}

function isFindingStatus(val: string): val is FindingStatus {
  return (FINDING_STATUSES as readonly string[]).includes(val);
}

function isClosedFindingStatus(val: string): val is ClosedFindingStatus {
  return (CLOSED_FINDING_STATUSES as readonly string[]).includes(val);
}

function parseFindingDocument(
  content: string,
  fileName: string,
  filePath: string,
  archived: boolean
): FindingRecord | undefined {
  const visibleLines = maskHtmlComments(content.split(/\r?\n/));

  let id: string | undefined;
  const fileMatch = fileName.match(FINDING_FILENAME_REGEX);
  if (fileMatch && fileMatch[1]) {
    id = normalizeFindingId(fileMatch[1]);
  }

  let title = '';
  for (const raw of visibleLines) {
    const trimmed = raw.trim();
    const h1 = trimmed.match(/^#\s+(.+)$/);
    if (h1 && h1[1]) {
      const headingText = h1[1].trim();
      if (!id) {
        const headingIdMatch = headingText.match(/^(F-\d+)\b/i);
        if (headingIdMatch && headingIdMatch[1]) {
          id = normalizeFindingId(headingIdMatch[1]);
        }
      }
      title = headingText.replace(/^F-\d+\s*[:—–-]\s*/i, '').trim() || headingText;
      break;
    }
  }

  if (!id) return undefined;
  const numericId = Number.parseInt(id.slice(2), 10);

  if (!title) {
    title = fileName
      .replace(/^F-\d+-?/i, '')
      .replace(/\.md$/i, '')
      .replace(/-/g, ' ')
      .trim();
  }

  let parsedStatus: FindingStatus | undefined;
  let date: string | undefined;
  let severity: string | undefined;
  let issue: string | undefined;
  let discoveredDuring: string | undefined;
  let resolvedBy: string | undefined;
  let resolvedDate: string | undefined;

  for (const raw of visibleLines) {
    const trimmed = raw.trim();
    const m = trimmed.match(/^[-*]\s+\*\*([^*]+)\*\*\s*:\s*(.*)$/);
    if (!m || !m[1]) continue;
    const key = m[1].trim().toLowerCase();
    const val = (m[2] ?? '').trim().replace(/^`|`$/g, '').trim();
    if (!val) continue;

    switch (key) {
      case 'status': {
        const lower = val.toLowerCase();
        if (isFindingStatus(lower)) {
          parsedStatus = lower;
        }
        break;
      }
      case 'date':
        date = val;
        break;
      case 'severity':
        severity = val;
        break;
      case 'issue':
        issue = val;
        break;
      case 'discovered during':
        discoveredDuring = val;
        break;
      case 'resolved by':
        resolvedBy = val;
        break;
      case 'resolved date':
        resolvedDate = val;
        break;
      default:
        break;
    }
  }

  const status: FindingStatus = archived
    ? parsedStatus && parsedStatus !== 'open'
      ? parsedStatus
      : 'resolved'
    : (parsedStatus ?? 'open');
  const isOpen = !archived && status === 'open';

  return {
    id,
    numericId,
    title,
    status,
    isOpen,
    archived,
    fileName,
    filePath,
    date,
    severity,
    issue,
    discoveredDuring,
    resolvedBy,
    resolvedDate
  };
}

/**
 * Scan `specs/findings/*.md` (active) and `specs/findings/archive/*.md` (archived, plus
 * `specs/findings/archived/*.md` fallback) and parse structured metadata for every finding.
 * Even if a top-level file was manually edited to `resolved`/`wontfix`/`superseded`, it is
 * classified as closed (`isOpen: false`).
 */
export async function listFindings(
  rootDir: string,
  options?: ListFindingsOptions
): Promise<FindingRecord[]> {
  const absRoot = path.resolve(rootDir);
  const findingsDir = path.join(absRoot, 'specs', 'findings');
  const scanDirs: Array<{ dir: string; archived: boolean }> = [
    { dir: findingsDir, archived: false },
    { dir: path.join(findingsDir, 'archive'), archived: true },
    { dir: path.join(findingsDir, 'archived'), archived: true }
  ];

  const records: FindingRecord[] = [];
  for (const { dir, archived } of scanDirs) {
    const files = await listMarkdownFiles(dir);
    for (const fileName of files) {
      const absFile = path.join(dir, fileName);
      const content = await fs.readFile(absFile, 'utf8');
      const relPath = path.relative(absRoot, absFile);
      const record = parseFindingDocument(content, fileName, relPath, archived);
      if (record) {
        records.push(record);
      }
    }
  }

  records.sort((a, b) => a.numericId - b.numericId || a.fileName.localeCompare(b.fileName));

  const filter = options?.filter ?? 'all';
  if (filter === 'open') return records.filter((r) => r.isOpen);
  if (filter === 'closed') return records.filter((r) => !r.isOpen);
  return records;
}

/**
 * Create a new numbered finding in `specs/findings/` with a strictly monotonic `F-NNN` ID
 * computed across active and archived findings so closed IDs are never reused.
 */
export async function runFinding(options: FindingOptions): Promise<{
  id: string;
  filePath: string;
}> {
  const absRoot = path.resolve(options.rootDir);
  const findingsDir = path.join(absRoot, 'specs', 'findings');
  await fs.mkdir(findingsDir, { recursive: true });

  const scanDirs = [
    findingsDir,
    path.join(findingsDir, 'archive'),
    path.join(findingsDir, 'archived')
  ];

  let maxNum = 0;
  for (const dir of scanDirs) {
    const existing = await listMarkdownFiles(dir);
    for (const name of existing) {
      const m = name.match(FINDING_FILENAME_REGEX);
      if (m && m[1]) {
        maxNum = Math.max(maxNum, Number.parseInt(m[1], 10));
      }
    }
  }

  const nextNum = String(maxNum + 1).padStart(3, '0');
  const id = `F-${nextNum}`;
  const slug = slugifyTitle(options.title) || 'discovery';
  const fileName = `${id}-${slug}.md`;
  const absFile = path.join(findingsDir, fileName);
  const today = new Date().toISOString().slice(0, 10);

  const content = `# ${id}: ${options.title}

- **Date**: ${today}
- **Severity**: ${options.severity ?? 'medium'}
- **Issue**: ${options.issue ? formatIssueRef(options.issue) || 'TBD' : 'TBD'}
- **Discovered During**: ${options.changeId ?? 'N/A'}
- **Status**: open

## Observation
<!-- Describe what was discovered and exact file/line or command output evidence. -->

## Why Deferred
<!-- Explain why this was logged instead of fixed inline (preventing scope creep). -->

## Suggested Structural Fix
<!-- Can this become a type check, lint rule, or standalone change? -->
`;

  await fs.writeFile(absFile, content, 'utf8');
  return { id, filePath: path.relative(absRoot, absFile) };
}

function updateFindingMarkdownForClose(
  content: string,
  updates: {
    status: ClosedFindingStatus;
    resolvedBy: string;
    resolvedDate: string;
    note?: string;
  }
): string {
  const lines = content.split(/\r?\n/);

  const findMetaIndex = (label: string): number => {
    const visible = maskHtmlComments(lines);
    const re = new RegExp(`^[-*]\\s+\\*\\*${label}\\*\\*\\s*:`, 'i');
    return visible.findIndex((l) => re.test(l.trim()));
  };

  // 1. Update or insert Status
  let statusIdx = findMetaIndex('Status');
  if (statusIdx !== -1) {
    lines[statusIdx] = `- **Status**: ${updates.status}`;
  } else {
    const visible = maskHtmlComments(lines);
    let insertAfter = -1;
    for (let i = 0; i < visible.length; i++) {
      const trimmed = visible[i]?.trim() ?? '';
      if (/^##\s+/.test(trimmed)) break;
      if (/^[-*]\s+\*\*[^*]+\*\*\s*:/.test(trimmed)) {
        insertAfter = i;
      }
    }
    if (insertAfter === -1) {
      const h1Idx = visible.findIndex((l) => /^#\s+/.test(l.trim()));
      insertAfter = h1Idx !== -1 ? h1Idx : 0;
    }
    lines.splice(insertAfter + 1, 0, `- **Status**: ${updates.status}`);
    statusIdx = insertAfter + 1;
  }

  // 2. Update or insert Resolved By
  let resolvedByIdx = findMetaIndex('Resolved By');
  if (resolvedByIdx !== -1) {
    lines[resolvedByIdx] = `- **Resolved By**: ${updates.resolvedBy}`;
  } else {
    lines.splice(statusIdx + 1, 0, `- **Resolved By**: ${updates.resolvedBy}`);
    resolvedByIdx = statusIdx + 1;
  }

  // 3. Update or insert Resolved Date
  const resolvedDateIdx = findMetaIndex('Resolved Date');
  if (resolvedDateIdx !== -1) {
    lines[resolvedDateIdx] = `- **Resolved Date**: ${updates.resolvedDate}`;
  } else {
    lines.splice(resolvedByIdx + 1, 0, `- **Resolved Date**: ${updates.resolvedDate}`);
  }

  // 4. Append or update ## Resolution section if note is provided
  const cleanNote = updates.note?.trim();
  if (cleanNote) {
    const visible = maskHtmlComments(lines);
    const resIdx = visible.findIndex((l) => /^##\s+Resolution\b/i.test(l.trim()));
    if (resIdx === -1) {
      while (lines.length > 0 && !(lines[lines.length - 1]?.trim())) {
        lines.pop();
      }
      lines.push('', '## Resolution', cleanNote);
    } else {
      let nextHeadingIdx = lines.length;
      for (let i = resIdx + 1; i < visible.length; i++) {
        if (/^##\s+/.test(visible[i]?.trim() ?? '')) {
          nextHeadingIdx = i;
          break;
        }
      }
      const replacement = nextHeadingIdx < lines.length ? [cleanNote, ''] : [cleanNote];
      lines.splice(resIdx + 1, nextHeadingIdx - resIdx - 1, ...replacement);
    }
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

/**
 * Close an open finding (or update a closed one with `force: true`), update metadata
 * (`Status`, `Resolved By`, `Resolved Date`, optional `## Resolution`), and move it into
 * `specs/findings/archive/`.
 */
export async function runCloseFinding(options: CloseFindingOptions): Promise<CloseFindingResult> {
  const absRoot = path.resolve(options.rootDir);
  const normalizedId = normalizeFindingId(options.id);
  if (!normalizedId) {
    throw new Error(`Invalid finding ID "${options.id}". Expected format like F-001 or 1.`);
  }

  const status: ClosedFindingStatus = options.status ?? 'resolved';
  if (!isClosedFindingStatus(status)) {
    throw new Error(
      `Invalid closing status "${String(status)}". Allowed: ${CLOSED_FINDING_STATUSES.join(', ')}.`
    );
  }

  const all = await listFindings(absRoot);
  const matches = all.filter((f) => f.id === normalizedId);
  const target = matches.find((f) => f.isOpen) ?? matches[0];
  if (!target) {
    throw new Error(`Finding not found: ${normalizedId}`);
  }

  if (!target.isOpen && !options.force) {
    throw new Error(
      `Finding ${normalizedId} is already closed (status: ${target.status}, path: ${target.filePath}). Pass --force to update it.`
    );
  }

  const resolvedBy = options.by?.trim() || 'manual';
  const resolvedDate = new Date().toISOString().slice(0, 10);
  const fromAbs = path.join(absRoot, target.filePath);
  const archiveDir = path.join(absRoot, 'specs', 'findings', 'archive');
  const toAbs = path.join(archiveDir, target.fileName);
  const toPath = path.relative(absRoot, toAbs);
  const moved = path.resolve(fromAbs) !== path.resolve(toAbs);

  if (moved && !options.force && (await pathExists(toAbs))) {
    throw new Error(`Archive target already exists: ${toPath}`);
  }

  if (!options.dryRun) {
    const rawContent = await fs.readFile(fromAbs, 'utf8');
    const updatedContent = updateFindingMarkdownForClose(rawContent, {
      status,
      resolvedBy,
      resolvedDate,
      note: options.note
    });
    await fs.mkdir(archiveDir, { recursive: true });
    await fs.writeFile(toAbs, updatedContent, 'utf8');
    if (moved) {
      await fs.unlink(fromAbs);
    }
  }

  return {
    id: normalizedId,
    status,
    resolvedBy,
    resolvedDate,
    fromPath: target.filePath,
    toPath,
    moved,
    dryRun: Boolean(options.dryRun)
  };
}

/**
 * Parse `- **Resolves Findings**: ...` from a `proposal.md` document, returning both the
 * deduplicated normalized `F-NNN` IDs and the 1-based line number (if present).
 */
export function extractResolvedFindingsWithLine(content: string): {
  ids: string[];
  line?: number;
} {
  const visibleLines = maskHtmlComments(content.split(/\r?\n/));

  for (let i = 0; i < visibleLines.length; i++) {
    const trimmed = visibleLines[i]?.trim() ?? '';
    const match = trimmed.match(/^[-*]\s+\*\*Resolves Findings?\*\*\s*:\s*(.*)$/i);
    if (!match) continue;

    const rhs = (match[1] ?? '').trim();
    if (!rhs || PLACEHOLDER_VALUE_REGEX.test(rhs)) {
      return { ids: [], line: i + 1 };
    }

    const seen = new Set<string>();
    const ids: string[] = [];
    const addId = (candidate: string | undefined) => {
      if (!candidate || seen.has(candidate)) return;
      seen.add(candidate);
      ids.push(candidate);
    };

    const segments = rhs.split(/[,;]+/);
    for (const seg of segments) {
      const cleaned = seg.trim().replace(/^[`*]+|[`*]+$/g, '').trim();
      if (!cleaned || PLACEHOLDER_VALUE_REGEX.test(cleaned)) continue;

      const direct = normalizeFindingId(cleaned);
      if (direct) {
        addId(direct);
        continue;
      }

      const inlineMatches = cleaned.matchAll(/\b[fF]-(\d+)\b/g);
      for (const m of inlineMatches) {
        if (m[1]) addId(normalizeFindingId(m[1]));
      }
    }

    return { ids, line: i + 1 };
  }

  return { ids: [] };
}

/**
 * Extract deduplicated, normalized `F-NNN` finding IDs declared in a `proposal.md`
 * `- **Resolves Findings**: ...` metadata line. Ignores HTML comments and `None`/`N/A`/`TBD`.
 */
export function extractResolvedFindingsFromProposal(content: string): string[] {
  return extractResolvedFindingsWithLine(content).ids;
}
