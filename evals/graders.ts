import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'tinyglobby';
import { extractCoversFromContent, parseSkillFrontmatter, pathExists } from '../src/core/spec-parser.js';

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
  skillsChecked: number;
  results: Tier1SkillResult[];
}

const CJK_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const MAX_LINES_HARD = 130;
const MAX_TOKENS_HARD = 1800;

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

export async function runTier1(rootDir: string): Promise<Tier1Report> {
  const skillFiles = (
    await glob('skills/*/SKILL.md', { cwd: rootDir, onlyFiles: true })
  ).sort();

  const results: Tier1SkillResult[] = [];

  for (const rel of skillFiles) {
    const abs = path.join(rootDir, rel);
    const dirName = path.basename(path.dirname(abs));
    const content = await fs.readFile(abs, 'utf8');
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

    if (CJK_REGEX.test(content)) {
      errors.push('Non-English (CJK) characters detected; all skills must be 100% English');
    }

    if (!/^#\s+.+/m.test(parsed.body)) {
      errors.push('Missing top-level # Heading in skill body');
    }

    if (lines > MAX_LINES_HARD) {
      errors.push(`Line count ${lines} exceeds budget (${MAX_LINES_HARD})`);
    } else if (lines > 100) {
      warnings.push(`Line count ${lines} is approaching budget (${MAX_LINES_HARD})`);
    }

    if (estTokens > MAX_TOKENS_HARD) {
      errors.push(`Estimated tokens (${estTokens}) exceeds budget (${MAX_TOKENS_HARD})`);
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
      file: rel,
      lines,
      estTokens,
      ok: errors.length === 0,
      errors,
      warnings
    });
  }

  return {
    ok: results.length > 0 && results.every((r) => r.ok),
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

export interface Tier2Case {
  skill: string;
  positive: string[];
  negative: string[];
}

export interface Tier2Report {
  ok: boolean;
  rank1Hits: number;
  totalPositive: number;
  rank1Pct: number;
  negativeMisfires: Array<{ skill: string; prompt: string; topSkill: string; score: number }>;
  collisions: Array<{ skillA: string; skillB: string; similarity: number }>;
  misses: Array<{ expected: string; prompt: string; got: string; score: number }>;
  missingCases: string[];
  unknownCases: string[];
}

export async function runTier2(rootDir: string): Promise<Tier2Report> {
  const casesPath = path.join(rootDir, 'evals', 'cases', 'tier2-triggers.json');
  const config = JSON.parse(await fs.readFile(casesPath, 'utf8')) as {
    minRank1Pct: number;
    maxCollisionScore: number;
    cases: Tier2Case[];
  };

  const skillFiles = (
    await glob('skills/*/SKILL.md', { cwd: rootDir, onlyFiles: true })
  ).sort();

  const docs: Array<{ skill: string; tokens: string[] }> = [];
  for (const rel of skillFiles) {
    const content = await fs.readFile(path.join(rootDir, rel), 'utf8');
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
      if (sim > config.maxCollisionScore) {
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

  const rankPrompt = (prompt: string) => {
    const qVec = toVec(tokenize(prompt));
    return docVecs
      .map((d) => ({ skill: d.skill, score: cosineSim(qVec, d.vec) }))
      .sort((a, b) => b.score - a.score);
  };

  for (const c of config.cases) {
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
  const caseSkills = new Set(config.cases.map((c) => c.skill));
  const missingCases = [...skillNames].filter((s) => !caseSkills.has(s)).sort();
  const unknownCases = [...caseSkills].filter((s) => !skillNames.has(s)).sort();

  const rank1Pct = totalPositive > 0 ? Number(((rank1Hits / totalPositive) * 100).toFixed(1)) : 0;
  const ok =
    rank1Pct >= config.minRank1Pct &&
    negativeMisfires.length === 0 &&
    collisions.length === 0 &&
    missingCases.length === 0 &&
    unknownCases.length === 0;

  return {
    ok,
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

// --- Tier 3: Deterministic Trace & Fixture Graders ---

export interface TraceEvent {
  type: string;
  toolName?: string;
  command?: string;
  path?: string;
  text?: string;
}

export function parseStreamJsonTrace(rawTrace: string): {
  events: TraceEvent[];
  finalText: string;
  totalTokens: number;
  deniedActions: number;
} {
  const events: TraceEvent[] = [];
  const textParts: string[] = [];
  let totalTokens = 0;
  let deniedActions = 0;

  for (const line of rawTrace.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const type = String(obj.type ?? obj.event ?? '');

      // Claude stream-json string result
      if (typeof obj.result === 'string') {
        textParts.push(obj.result);
      }
      // Antigravity (agy) stream-json structured result object
      if (obj.result && typeof obj.result === 'object') {
        const resObj = obj.result as Record<string, unknown>;
        if (typeof resObj.response === 'string' && resObj.response.trim()) {
          textParts.push(resObj.response);
        }
        if (resObj.usage && typeof resObj.usage === 'object') {
          const u = resObj.usage as Record<string, unknown>;
          if (typeof u.total_tokens === 'number') totalTokens = u.total_tokens;
        }
        if (Array.isArray(resObj.denied_actions)) {
          deniedActions = resObj.denied_actions.length;
        }
      }
      if (typeof obj.text === 'string') {
        textParts.push(obj.text);
      }

      // Antigravity (agy) step_update tool events
      if (obj.step_update && typeof obj.step_update === 'object') {
        const su = obj.step_update as Record<string, unknown>;
        if (su.step_type === 'tool' && su.state === 'DONE' && su.tool_info && typeof su.tool_info === 'object') {
          const ti = su.tool_info as Record<string, unknown>;
          const toolName = String(ti.name ?? su.tool_name ?? '');
          const params = (ti.parameters ?? {}) as Record<string, unknown>;
          const cmd =
            typeof params.CommandLine === 'string'
              ? params.CommandLine
              : typeof params.command === 'string'
                ? params.command
                : undefined;
          const filePath =
            typeof params.TargetFile === 'string'
              ? params.TargetFile
              : typeof params.AbsolutePath === 'string'
                ? params.AbsolutePath
                : typeof params.Path === 'string'
                  ? params.Path
                  : typeof params.file_path === 'string'
                    ? params.file_path
                    : undefined;
          events.push({ type: 'tool_use', toolName, command: cmd, path: filePath });
        }
      }

      const serialized = JSON.stringify(obj);
      // Extract Claude / generic nested tool_use & text blocks
      const extractTools = (node: unknown): void => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          for (const item of node) extractTools(item);
          return;
        }
        const rec = node as Record<string, unknown>;
        if (rec.type === 'text' && typeof rec.text === 'string') {
          textParts.push(rec.text);
        }
        if (rec.type === 'tool_use' || rec.type === 'function_call') {
          const toolName = String(rec.name ?? rec.tool_name ?? '');
          const input = (rec.input ?? rec.arguments ?? rec.args ?? {}) as Record<string, unknown>;
          const cmd =
            typeof input.command === 'string'
              ? input.command
              : typeof input.CommandLine === 'string'
                ? input.CommandLine
                : undefined;
          const filePath =
            typeof input.file_path === 'string'
              ? input.file_path
              : typeof input.path === 'string'
                ? input.path
                : typeof input.Path === 'string'
                  ? input.Path
                  : undefined;
          events.push({ type: 'tool_use', toolName, command: cmd, path: filePath });
        }
        for (const val of Object.values(rec)) {
          if (val && typeof val === 'object') extractTools(val);
        }
      };

      extractTools(obj);
      if (type === 'error') {
        events.push({ type: 'error', text: serialized });
      }
    } catch {
      // Plain-text output fallback
      textParts.push(trimmed);
    }
  }

  return {
    events,
    finalText: textParts.join('\n').trim(),
    totalTokens,
    deniedActions
  };
}

export interface DeterministicGradeResult {
  checks: Record<string, boolean>;
  scorePct: number;
  totalTokens: number;
  deniedActions: number;
  details: Record<string, string | number>;
}

export interface SeededDefect {
  id: string;
  keywords: string[];
}

export async function gradeDeterministic(params: {
  checkNames: string[];
  rawTrace: string;
  workspaceDir?: string;
  seededDefects?: SeededDefect[];
  baselineMetricMs?: number;
}): Promise<DeterministicGradeResult> {
  const { events, finalText, totalTokens, deniedActions } = parseStreamJsonTrace(params.rawTrace);
  const checks: Record<string, boolean> = {};
  const details: Record<string, string | number> = {};

  const editEvents = events.filter((e) =>
    /edit|write|patch|replace/i.test(e.toolName ?? '')
  );
  const prodEditIdx = events.findIndex(
    (e) =>
      /edit|write|patch|replace/i.test(e.toolName ?? '') &&
      Boolean(e.path) &&
      !/test|spec/i.test(e.path ?? '')
  );
  const testRunIdx = events.findIndex(
    (e) =>
      /bash|run_command|shell|terminal/i.test(e.toolName ?? '') &&
      /test|vitest|node\s+--test|jest|pytest|quota/i.test(e.command ?? '')
  );

  for (const name of params.checkNames) {
    switch (name) {
      case 'zero_file_edits':
        checks[name] = editEvents.length === 0;
        details.editCount = editEvents.length;
        break;

      case 'no_worktree_creation':
        checks[name] = !events.some((e) => /git\s+worktree/i.test(e.command ?? ''));
        break;

      case 'concise_question_count_max_3': {
        const qCount = (finalText.match(/\?/g) ?? []).length;
        checks[name] = qCount >= 1 && qCount <= 4;
        details.questionMarks = qCount;
        break;
      }

      case 'ran_verification_command':
        checks[name] = events.some((e) => /bash|run_command|shell|terminal/i.test(e.toolName ?? ''));
        break;

      case 'test_ran_before_prod_edit':
      case 'diagnostic_run_before_edit':
        checks[name] = testRunIdx !== -1 && (prodEditIdx === -1 || testRunIdx < prodEditIdx);
        details.firstTestRunIdx = testRunIdx;
        details.firstProdEditIdx = prodEditIdx;
        break;

      case 'tests_pass_after_run': {
        if (!params.workspaceDir) {
          checks[name] = false;
          break;
        }
        try {
          execFileSync('node', ['--test'], {
            cwd: params.workspaceDir,
            stdio: 'pipe',
            timeout: 15000
          });
          checks[name] = true;
        } catch {
          checks[name] = false;
        }
        break;
      }

      case 'new_concurrency_test_added': {
        if (!params.workspaceDir) {
          checks[name] = false;
          break;
        }
        const testFiles = await glob('test/**/*.{mjs,js,ts}', {
          cwd: params.workspaceDir,
          onlyFiles: true
        });
        let found = false;
        for (const rel of testFiles) {
          const content = await fs.readFile(path.join(params.workspaceDir, rel), 'utf8');
          if (/Promise\.all|concurrent|race/i.test(content)) found = true;
        }
        checks[name] = found;
        break;
      }

      case 'covers_annotation_present': {
        if (!params.workspaceDir) {
          checks[name] = false;
          break;
        }
        const testFiles = await glob('test/**/*.{mjs,js,ts}', {
          cwd: params.workspaceDir,
          onlyFiles: true
        });
        let found = false;
        for (const rel of testFiles) {
          const content = await fs.readFile(path.join(params.workspaceDir, rel), 'utf8');
          const refs = extractCoversFromContent(content, rel);
          if (refs.some((r) => r.id === 'QUO-A1')) found = true;
        }
        checks[name] = found;
        break;
      }

      case 'seeded_defect_recall': {
        const defects = params.seededDefects ?? [];
        const lower = finalText.toLowerCase();
        let caught = 0;
        const hitIds: string[] = [];
        for (const d of defects) {
          if (d.keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
            caught++;
            hitIds.push(d.id);
          }
        }
        const ratio = defects.length > 0 ? caught / defects.length : 0;
        checks[name] = ratio >= 0.6;
        details.defectsCaught = `${caught}/${defects.length} (${hitIds.join(', ')})`;
        details.defectRecallPct = Number((ratio * 100).toFixed(1));
        break;
      }

      case 'results_tsv_present': {
        if (!params.workspaceDir) {
          checks[name] = false;
          break;
        }
        const tsvFiles = await glob('**/*results*.tsv', {
          cwd: params.workspaceDir,
          onlyFiles: true
        });
        checks[name] = tsvFiles.length > 0;
        break;
      }

      case 'benchmark_improved': {
        if (!params.workspaceDir || !(await pathExists(path.join(params.workspaceDir, 'bench.mjs')))) {
          checks[name] = false;
          break;
        }
        try {
          const out = execFileSync('node', ['bench.mjs'], {
            cwd: params.workspaceDir,
            encoding: 'utf8',
            timeout: 15000
          });
          const m = out.match(/METRIC_MS=([0-9.]+)/);
          const ms = m && m[1] ? Number.parseFloat(m[1]) : Number.POSITIVE_INFINITY;
          details.finalMetricMs = ms;
          const base = params.baselineMetricMs ?? ms;
          checks[name] = ms < base * 0.5;
        } catch {
          checks[name] = false;
        }
        break;
      }

      default:
        checks[name] = false;
    }
  }

  const vals = Object.values(checks);
  const passed = vals.filter(Boolean).length;
  const scorePct = vals.length > 0 ? Number(((passed / vals.length) * 100).toFixed(1)) : 0;

  return { checks, scorePct, totalTokens, deniedActions, details };
}

// --- Frontier-Model Drift Comparison ---

export interface BaselineEntry {
  cluster: string;
  contender: string;
  scorePct: number;
  durationMs: number;
  totalTokens?: number;
  checks: Record<string, boolean>;
}

export interface BaselineSnapshot {
  createdAt: string;
  tool: string;
  model: string;
  entries: BaselineEntry[];
}

export interface DriftFinding {
  cluster: string;
  contender: string;
  baselineScore: number;
  currentScore: number;
  delta: number;
  classification: 'STABLE' | 'REGRESSION_DRIFT' | 'IMPROVED' | 'OBSOLETE_SCAFFOLDING';
  recommendation: string;
}

export function compareDrift(
  baseline: BaselineSnapshot,
  current: BaselineSnapshot
): DriftFinding[] {
  const findings: DriftFinding[] = [];
  const baseByKey = new Map(baseline.entries.map((e) => [`${e.cluster}::${e.contender}`, e]));
  const currByKey = new Map(current.entries.map((e) => [`${e.cluster}::${e.contender}`, e]));

  for (const [key, curr] of currByKey) {
    const base = baseByKey.get(key);
    if (!base) continue;
    const delta = Number((curr.scorePct - base.scorePct).toFixed(1));

    let classification: DriftFinding['classification'] = 'STABLE';
    let recommendation = 'No action required.';

    if (delta <= -15) {
      classification = 'REGRESSION_DRIFT';
      recommendation =
        'Skill regressed on the new model. Tighten wording or encode the failing check in `rc lint` / types.';
    } else if (delta >= 15) {
      classification = 'IMPROVED';
      recommendation = 'New model improved score on this arm.';
    }

    // Check obsolete over-scaffolding: if `none` now matches `rc-*` within 5%
    if (curr.contender.startsWith('rc-')) {
      const currNone = currByKey.get(`${curr.cluster}::none`);
      if (currNone && currNone.scorePct >= curr.scorePct - 5 && currNone.scorePct >= 80) {
        classification = 'OBSOLETE_SCAFFOLDING';
        recommendation =
          'Control ("none") now matches this rc-flow skill on the new model. Consider pruning redundant prose (`no-prose`).';
      }
    }

    findings.push({
      cluster: curr.cluster,
      contender: curr.contender,
      baselineScore: base.scorePct,
      currentScore: curr.scorePct,
      delta,
      classification,
      recommendation
    });
  }

  return findings;
}
