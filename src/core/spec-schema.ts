import { z } from 'zod';

/**
 * Capability code: 2-4 uppercase alphanumeric characters (e.g. SYS, INF, K8S, AUTH).
 */
export const CAPABILITY_CODE_REGEX = /^[A-Z0-9]{2,4}$/;

/**
 * Permanent Spec ID: <CODE>-<SectionLetter><Number>[lowercaseSubClause]
 * Examples: SYS-A1, SYS-A1b, K8S-B12a
 */
export const SPEC_ID_REGEX = /^([A-Z0-9]{2,4})-([A-Z])(\d+)([a-z])?$/;

/**
 * Inline Spec ID definition in spec.md or test.md:
 * Matches list items or headings like:
 *   - `SYS-A1`: ...
 *   - **SYS-A1b** [REMOVED]: ...
 *   ### SYS-A1 ...
 *   | SYS-A1 | L1 | ... |
 */
export const SPEC_ID_EXTRACT_REGEX = /\b([A-Z0-9]{2,4}-[A-Z]\d+[a-z]?)\b/g;

/**
 * Change folder naming aligned with Issue types:
 * <type>-<id>-<slug>, e.g. feat-123-batch-inference, bug-AIAVI-45-race-fix, test-AIAVI-88-e2e-suite
 */
export const CHANGE_TYPES = [
  'feat',
  'bug',
  'refactor',
  'chore',
  'perf',
  'test',
  'research'
] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];

export const CHANGE_DIR_REGEX =
  /^(feat|bug|refactor|chore|perf|test|research)-([A-Za-z][A-Za-z0-9]*-\d+|[a-zA-Z0-9]+)-([a-z0-9-]+)$/;

export interface ParsedChangeId {
  type: ChangeType;
  issueId: string;
  slug: string;
}

/**
 * Normalize an issue or ticket identifier, preserving internal hyphens for
 * ticket keys like `AIAVI-123` while stripping leading `#` and invalid chars.
 */
export function normalizeIssueId(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .replace(/[^a-zA-Z0-9-]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Format an issue/ticket reference for human-readable Markdown and commit titles:
 * - Purely numeric IDs (GitHub/GitLab): `123` -> `#123`
 * - Ticket keys with prefix/hyphen (Jira/Linear): `AIAVI-123` -> `AIAVI-123`
 */
export function formatIssueRef(rawId: string): string {
  const clean = normalizeIssueId(rawId);
  if (!clean) return '';
  return /^\d+$/.test(clean) ? `#${clean}` : clean;
}

/**
 * Parse a change folder name `<type>-<id>-<slug>` into its structured components.
 */
export function parseChangeId(changeId: string): ParsedChangeId | undefined {
  const match = changeId.match(CHANGE_DIR_REGEX);
  if (!match || !match[1] || !match[2] || !match[3]) return undefined;
  return {
    type: match[1] as ChangeType,
    issueId: match[2],
    slug: match[3]
  };
}

/**
 * Multi-language Covers annotation in test files:
 * Supports `# Covers: SYS-A1, SYS-A2`, `// Covers: SYS-A1`, `/* Covers: SYS-A1 * /`
 */
export const COVERS_LINE_REGEX = /(?:^|\s)(?:#|\/\/|\/\*)\s*Covers:\s*([^\n*]+)/gi;

export const TEST_TIERS = ['L1', 'L2', 'L3'] as const;
export type TestTier = (typeof TEST_TIERS)[number];

export const SkillFrontmatterSchema = z.object({
  name: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Skill name must be lowercase kebab-case'),
  description: z.string().min(15).max(500),
  version: z.string().optional(),
  category: z.enum(['primary', 'supporting']).optional(),
  'disable-model-invocation': z.boolean().optional()
});

export type SkillFrontmatter = z.infer<typeof SkillFrontmatterSchema>;

export interface DomainRegistryEntry {
  code: string;
  domain: string;
  description: string;
}

export interface SpecEntry {
  id: string;
  code: string;
  file: string;
  line: number;
  removed: boolean;
  text: string;
}

export interface TestPlanEntry {
  id: string;
  tier: TestTier;
  file: string;
  line: number;
  removed: boolean;
  text: string;
}

export interface CoverReference {
  id: string;
  file: string;
  line: number;
}

export interface LintIssue {
  severity: 'error' | 'warning';
  code: string;
  file: string;
  line?: number;
  message: string;
}

export interface LintReport {
  ok: boolean;
  errors: LintIssue[];
  warnings: LintIssue[];
  stats: {
    domains: number;
    activeChanges: number;
    specIds: number;
    removedSpecIds: number;
    l1TestItems: number;
    coveredL1Items: number;
    l2TestItems: number;
    coveredL2Items: number;
    coverAnnotations: number;
    skillsChecked: number;
  };
}
