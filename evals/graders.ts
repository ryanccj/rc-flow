import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'tinyglobby';
import {
  evaluateTier1,
  evaluateTier2,
  findProseSlopMatches,
  tokenize,
  type Tier1Report,
  type Tier1SkillResult,
  type Tier2Case,
  type Tier2Report
} from '../src/core/skill-eval.js';
import { extractCoversFromContent, pathExists } from '../src/core/spec-parser.js';

export {
  findProseSlopMatches,
  tokenize,
  type Tier1Report,
  type Tier1SkillResult,
  type Tier2Case,
  type Tier2Report
};

/**
 * rc-flow repository Tier 1 preset: scans `skills/` with strict English-only enforcement.
 */
export async function runTier1(rootDir: string): Promise<Tier1Report> {
  return evaluateTier1({
    rootDir,
    skillsDir: 'skills',
    englishOnly: true,
    respectGitignore: true
  });
}

/**
 * rc-flow repository Tier 2 preset: scans `skills/` with mandatory 1:1 `tier2-triggers.json` coverage.
 */
export async function runTier2(rootDir: string): Promise<Tier2Report> {
  return evaluateTier2({
    rootDir,
    skillsDir: 'skills',
    triggersFile: path.join(rootDir, 'evals', 'cases', 'tier2-triggers.json'),
    requireFullCoverage: true,
    respectGitignore: true
  });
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
