import fs from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'tinyglobby';
import { z } from 'zod';
import { getGitIgnoredPaths, parseSkillFrontmatter, pathExists } from './spec-parser.js';

export const DEFAULT_SKILLS_DIR = '.agents/skills';
export const DEFAULT_MAX_LINES = 130;
export const DEFAULT_MAX_TOKENS = 1800;
export const DEFAULT_MAX_COLLISION_SCORE = 0.72;
export const DEFAULT_MIN_RANK1_PCT = 90;

const CJK_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

const PROSE_SLOP_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'in order to', regex: /\bin order to\b/i },
  { label: 'it is important to note', regex: /\bit is important to note\b/i },
  { label: 'delve', regex: /\bdelve(?:s|d|ing)?\b/i },
  { label: 'leverage', regex: /(?<![a-z0-9-])leverage(?:s|d|ing)?\b/i },
  { label: 'pivotal', regex: /\bpivotal\b/i },
  { label: 'showcase', regex: /\bshowcase(?:s|d|ing)?\b/i },
  { label: 'vibrant', regex: /\bvibrant\b/i },
  { label: 'tapestry', regex: /\btapestry\b/i },
  { label: 'testament', regex: /\btestament\b/i },
  { label: 'seamless', regex: /\bseamless(?:ly)?\b/i },
  { label: 'serves as', regex: /\bserves as\b/i },
  { label: 'stands as', regex: /\bstands as\b/i },
  { label: 'boasts', regex: /\bboasts\b/i }
];

export interface Tier1SkillResult {
  skill: string;
  file: string;
  lines: number;
  estTokens: number;
  ok: boolean;
  errors: string[];
  warnings: string[];
}

export interface Tier1Report {
  ok: boolean;
  skillsDir: string;
  skillsChecked: number;
  results: Tier1SkillResult[];
}

export interface Tier1Options {
  rootDir: string;
  skillsDir?: string;
  englishOnly?: boolean;
  maxLines?: number;
  maxTokens?: number;
  respectGitignore?: boolean;
}

const Tier2CaseSchema = z.object({
  skill: z.string().min(1),
  positive: z.array(z.string()),
  negative: z.array(z.string()).default([])
});

export const Tier2TriggersFileSchema = z.object({
  version: z.string().optional(),
  minRank1Pct: z.number().min(0).max(100).optional(),
  maxCollisionScore: z.number().min(0).max(1).optional(),
  cases: z.array(Tier2CaseSchema).min(1)
});

export type Tier2Case = z.infer<typeof Tier2CaseSchema>;
export type Tier2TriggersFile = z.infer<typeof Tier2TriggersFileSchema>;

export interface Tier2Report {
  ok: boolean;
  skillsDir: string;
  skillsChecked: number;
  triggersEvaluated: boolean;
  triggersFile?: string;
  minRank1Pct: number;
  maxCollisionScore: number;
  rank1Hits: number;
  totalPositive: number;
  rank1Pct: number;
  negativeMisfires: Array<{ skill: string; prompt: string; topSkill: string; score: number }>;
  collisions: Array<{ skillA: string; skillB: string; similarity: number }>;
  misses: Array<{ expected: string; prompt: string; got: string; score: number }>;
  missingCases: string[];
  unknownCases: string[];
}

export interface Tier2Options {
  rootDir: string;
  skillsDir?: string;
  triggersFile?: string;
  requireFullCoverage?: boolean;
  maxCollisionScore?: number;
  minRank1Pct?: number;
  respectGitignore?: boolean;
}

function assertPositiveInt(value: number, name: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer (received ${value})`);
  }
}

function assertRange(value: number, min: number, max: number, name: string): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be between ${min} and ${max} (received ${value})`);
  }
}

async function discoverSkillFiles(
  rootDir: string,
  skillsDir: string,
  respectGitignore: boolean
): Promise<Array<{ absPath: string; relPath: string; dirName: string }>> {
  const absRoot = path.resolve(rootDir);
  const absSkillsDir = path.isAbsolute(skillsDir)
    ? skillsDir
    : path.resolve(absRoot, skillsDir);

  if (!(await pathExists(absSkillsDir))) {
    return [];
  }

  const entries = (
    await glob('*/SKILL.md', { cwd: absSkillsDir, onlyFiles: true })
  ).sort();

  const items = entries.map((entry) => {
    const absPath = path.join(absSkillsDir, entry);
    const relFromRoot = path.relative(absRoot, absPath);
    const isInsideRoot =
      relFromRoot !== '' && !relFromRoot.startsWith('..') && !path.isAbsolute(relFromRoot);
    const relPath = isInsideRoot ? relFromRoot.replace(/\\/g, '/') : absPath;
    const dirName = path.basename(path.dirname(absPath));
    return { absPath, relPath, dirName, isInsideRoot };
  });

  if (!respectGitignore) {
    return items.map(({ absPath, relPath, dirName }) => ({ absPath, relPath, dirName }));
  }

  const inRootRelPaths = items.filter((i) => i.isInsideRoot).map((i) => i.relPath);
  const ignored = await getGitIgnoredPaths(absRoot, inRootRelPaths);

  return items
    .filter((i) => !i.isInsideRoot || !ignored.has(i.relPath))
    .map(({ absPath, relPath, dirName }) => ({ absPath, relPath, dirName }));
}

/**
 * Strip fenced code blocks and inline code spans before scanning prose for AI-slop tells
 * so literal examples in backticks do not trigger false positives.
 */
export function findProseSlopMatches(markdown: string): string[] {
  const proseOnly = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]+`/g, ' ');

  const hits: string[] = [];
  for (const { label, regex } of PROSE_SLOP_PATTERNS) {
    if (regex.test(proseOnly)) {
      hits.push(label);
    }
  }
  return hits;
}

/**
 * Run Tier 1 structural, budget, optional English-only, and prose-slop checks on SKILL.md files.
 */
export async function evaluateTier1(options: Tier1Options): Promise<Tier1Report> {
  const skillsDir = options.skillsDir ?? DEFAULT_SKILLS_DIR;
  const englishOnly = options.englishOnly ?? false;
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES;
  const maxTokens = options.maxTokens ?? DEFAULT_MAX_TOKENS;
  const respectGitignore = options.respectGitignore ?? true;

  assertPositiveInt(maxLines, 'maxLines');
  assertPositiveInt(maxTokens, 'maxTokens');

  const warnLines = maxLines >= DEFAULT_MAX_LINES ? 100 : Math.floor(maxLines * 0.8);
  const skillFiles = await discoverSkillFiles(options.rootDir, skillsDir, respectGitignore);
  const results: Tier1SkillResult[] = [];

  for (const { absPath, relPath, dirName } of skillFiles) {
    const content = await fs.readFile(absPath, 'utf8');
    const lines = content.split(/\r?\n/).length;
    const estTokens = Math.ceil(content.length / 4);
    const errors: string[] = [];
    const warnings: string[] = [];

    const parsed = parseSkillFrontmatter(content);
    if (!parsed.valid || !parsed.data) {
      errors.push(parsed.error ?? 'Invalid frontmatter');
    } else if (parsed.data.name !== dirName) {
      errors.push(`Frontmatter name "${parsed.data.name}" does not match folder "${dirName}"`);
    }

    if (englishOnly && CJK_REGEX.test(content)) {
      errors.push('Non-English (CJK) characters detected; all skills must be 100% English');
    }

    if (!/^#\s+.+/m.test(parsed.body)) {
      errors.push('Missing top-level # Heading in skill body');
    }

    if (lines > maxLines) {
      errors.push(`Line count ${lines} exceeds budget (${maxLines})`);
    } else if (lines > warnLines) {
      warnings.push(`Line count ${lines} is approaching budget (${maxLines})`);
    }

    if (estTokens > maxTokens) {
      errors.push(`Estimated tokens (${estTokens}) exceeds budget (${maxTokens})`);
    }

    const slopHits = findProseSlopMatches(
      `${parsed.data?.description ?? ''}\n${parsed.body}`
    );
    if (slopHits.length > 0) {
      warnings.push(
        `AI-slop prose detected (${slopHits.join(', ')}); prefer plain concrete phrasing`
      );
    }

    results.push({
      skill: dirName,
      file: relPath,
      lines,
      estTokens,
      ok: errors.length === 0,
      errors,
      warnings
    });
  }

  return {
    ok: results.length > 0 && results.every((r) => r.ok),
    skillsDir,
    skillsChecked: results.length,
    results
  };
}

// --- Tier 2: Deterministic Stemmed TF-IDF Trigger & Collision Routing ---

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'into',
  'is', 'it', 'of', 'on', 'or', 'that', 'the', 'to', 'use', 'when', 'with', 'you',
  'your', 'before', 'after', 'any', 'all', 'this', 'can', 'not', 'only', 'via'
]);

function stem(word: string): string {
  return word
    .replace(/(ing|tion|ation|ment|ness|ities|ity|ies|ied|ed|es|s)$/, '')
    .replace(/[^a-z0-9-]/g, '');
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
    .map(stem)
    .filter((w) => w.length >= 2);
}

function cosineSim(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, v] of a) {
    normA += v * v;
    const bv = b.get(k);
    if (bv) dot += v * bv;
  }
  for (const v of b.values()) {
    normB += v * v;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

async function loadTriggersFile(
  rootDir: string,
  triggersFile: string
): Promise<{ absPath: string; config: Tier2TriggersFile }> {
  const absRoot = path.resolve(rootDir);
  const absPath = path.isAbsolute(triggersFile)
    ? triggersFile
    : path.resolve(absRoot, triggersFile);

  if (!(await pathExists(absPath))) {
    throw new Error(`Triggers file not found: ${triggersFile}`);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(absPath, 'utf8'));
  } catch (err) {
    throw new Error(
      `Invalid JSON in triggers file "${triggersFile}": ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const parsed = Tier2TriggersFileSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`).join('; ');
    throw new Error(`Invalid triggers file "${triggersFile}": ${detail}`);
  }

  return { absPath, config: parsed.data };
}

/**
 * Run Tier 2 pairwise description collision checks and optional TF-IDF trigger-routing evaluation.
 */
export async function evaluateTier2(options: Tier2Options): Promise<Tier2Report> {
  const skillsDir = options.skillsDir ?? DEFAULT_SKILLS_DIR;
  const requireFullCoverage = options.requireFullCoverage ?? false;
  const respectGitignore = options.respectGitignore ?? true;

  if (options.maxCollisionScore !== undefined) {
    assertRange(options.maxCollisionScore, 0, 1, 'maxCollisionScore');
  }
  if (options.minRank1Pct !== undefined) {
    assertRange(options.minRank1Pct, 0, 100, 'minRank1Pct');
  }

  let triggersConfig: Tier2TriggersFile | undefined;
  let normalizedTriggersFile: string | undefined;

  if (options.triggersFile) {
    const loaded = await loadTriggersFile(options.rootDir, options.triggersFile);
    triggersConfig = loaded.config;
    normalizedTriggersFile = options.triggersFile;
  }

  const maxCollisionScore =
    options.maxCollisionScore ?? triggersConfig?.maxCollisionScore ?? DEFAULT_MAX_COLLISION_SCORE;
  const minRank1Pct =
    options.minRank1Pct ?? triggersConfig?.minRank1Pct ?? DEFAULT_MIN_RANK1_PCT;

  const skillFiles = await discoverSkillFiles(options.rootDir, skillsDir, respectGitignore);
  const docs: Array<{ skill: string; tokens: string[] }> = [];

  for (const { absPath } of skillFiles) {
    const content = await fs.readFile(absPath, 'utf8');
    const parsed = parseSkillFrontmatter(content);
    if (!parsed.valid || !parsed.data) continue;
    const docText = `${parsed.data.name.replace(/-/g, ' ')} ${parsed.data.description}`;
    docs.push({ skill: parsed.data.name, tokens: tokenize(docText) });
  }

  // Compute IDF
  const df = new Map<string, number>();
  for (const d of docs) {
    for (const tok of new Set(d.tokens)) {
      df.set(tok, (df.get(tok) ?? 0) + 1);
    }
  }
  const N = docs.length;
  const toVec = (tokens: string[]): Map<string, number> => {
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    const vec = new Map<string, number>();
    for (const [t, count] of tf) {
      const idf = Math.log((N + 1) / ((df.get(t) ?? 0) + 1)) + 1;
      vec.set(t, (count / tokens.length) * idf);
    }
    return vec;
  };

  const docVecs = docs.map((d) => ({ skill: d.skill, vec: toVec(d.tokens) }));

  // Check pairwise collisions
  const collisions: Tier2Report['collisions'] = [];
  for (let i = 0; i < docVecs.length; i++) {
    for (let j = i + 1; j < docVecs.length; j++) {
      const a = docVecs[i]!;
      const b = docVecs[j]!;
      const sim = cosineSim(a.vec, b.vec);
      if (sim > maxCollisionScore) {
        collisions.push({
          skillA: a.skill,
          skillB: b.skill,
          similarity: Number(sim.toFixed(3))
        });
      }
    }
  }

  let rank1Hits = 0;
  let totalPositive = 0;
  const misses: Tier2Report['misses'] = [];
  const negativeMisfires: Tier2Report['negativeMisfires'] = [];
  let missingCases: string[] = [];
  let unknownCases: string[] = [];

  if (triggersConfig) {
    const rankPrompt = (prompt: string) => {
      const qVec = toVec(tokenize(prompt));
      return docVecs
        .map((d) => ({ skill: d.skill, score: cosineSim(qVec, d.vec) }))
        .sort((a, b) => b.score - a.score);
    };

    for (const c of triggersConfig.cases) {
      for (const pos of c.positive) {
        totalPositive++;
        const ranked = rankPrompt(pos);
        const top = ranked[0];
        if (top && top.skill === c.skill) {
          rank1Hits++;
        } else {
          misses.push({
            expected: c.skill,
            prompt: pos,
            got: top?.skill ?? 'none',
            score: Number((top?.score ?? 0).toFixed(3))
          });
        }
      }

      for (const neg of c.negative) {
        const ranked = rankPrompt(neg);
        const top = ranked[0];
        if (top && top.skill === c.skill && top.score > 0.15) {
          negativeMisfires.push({
            skill: c.skill,
            prompt: neg,
            topSkill: top.skill,
            score: Number(top.score.toFixed(3))
          });
        }
      }
    }

    const skillNames = new Set(docs.map((d) => d.skill));
    const caseSkills = new Set(triggersConfig.cases.map((c) => c.skill));
    missingCases = [...skillNames].filter((s) => !caseSkills.has(s)).sort();
    unknownCases = [...caseSkills].filter((s) => !skillNames.has(s)).sort();
  }

  const rank1Pct = totalPositive > 0 ? Number(((rank1Hits / totalPositive) * 100).toFixed(1)) : 0;
  const triggersEvaluated = Boolean(triggersConfig);
  const triggersOk =
    !triggersEvaluated ||
    ((totalPositive === 0 || rank1Pct >= minRank1Pct) &&
      negativeMisfires.length === 0 &&
      unknownCases.length === 0 &&
      (!requireFullCoverage || missingCases.length === 0));

  const ok = docs.length > 0 && collisions.length === 0 && triggersOk;

  return {
    ok,
    skillsDir,
    skillsChecked: docs.length,
    triggersEvaluated,
    triggersFile: normalizedTriggersFile,
    minRank1Pct,
    maxCollisionScore,
    rank1Hits,
    totalPositive,
    rank1Pct,
    negativeMisfires,
    collisions,
    misses,
    missingCases,
    unknownCases
  };
}
