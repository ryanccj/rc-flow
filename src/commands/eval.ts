import path from 'node:path';
import {
  DEFAULT_SKILLS_DIR,
  evaluateTier1,
  evaluateTier2,
  type Tier1Report,
  type Tier2Report
} from '../core/skill-eval.js';
import { recordTelemetry } from '../core/telemetry.js';

export interface EvalOptions {
  rootDir: string;
  skillsDir?: string;
  tier1?: boolean;
  tier2?: boolean;
  triggersFile?: string;
  requireFullCoverage?: boolean;
  englishOnly?: boolean;
  maxLines?: number;
  maxTokens?: number;
  maxCollisionScore?: number;
  minRank1Pct?: number;
  strict?: boolean;
  respectGitignore?: boolean;
}

export interface EvalReport {
  ok: boolean;
  skillsDir: string;
  strict: boolean;
  tier1?: Tier1Report;
  tier2?: Tier2Report;
}

export async function runEval(options: EvalOptions): Promise<EvalReport> {
  const start = Date.now();
  const rootDir = path.resolve(options.rootDir);
  const skillsDir = options.skillsDir ?? DEFAULT_SKILLS_DIR;
  const strict = options.strict ?? false;
  const runTier1Flag = options.tier1 || (!options.tier1 && !options.tier2);
  const runTier2Flag = options.tier2 || (!options.tier1 && !options.tier2);

  const tier1 = runTier1Flag
    ? await evaluateTier1({
        rootDir,
        skillsDir,
        englishOnly: options.englishOnly,
        maxLines: options.maxLines,
        maxTokens: options.maxTokens,
        respectGitignore: options.respectGitignore
      })
    : undefined;

  const tier2 = runTier2Flag
    ? await evaluateTier2({
        rootDir,
        skillsDir,
        triggersFile: options.triggersFile,
        requireFullCoverage: options.requireFullCoverage,
        maxCollisionScore: options.maxCollisionScore,
        minRank1Pct: options.minRank1Pct,
        respectGitignore: options.respectGitignore
      })
    : undefined;

  const tier1Warnings = tier1
    ? tier1.results.reduce((sum, r) => sum + r.warnings.length, 0)
    : 0;
  const tier1Ok = !tier1 || (tier1.ok && (!strict || tier1Warnings === 0));
  const tier2Ok = !tier2 || tier2.ok;
  const ok = tier1Ok && tier2Ok;
  const skillsChecked = tier1?.skillsChecked ?? tier2?.skillsChecked ?? 0;

  await recordTelemetry(rootDir, {
    stage: 'eval',
    durationMs: Date.now() - start,
    exitCode: ok ? 0 : 1,
    metadata: {
      skillsChecked,
      tier1Ok,
      tier2Ok,
      strict
    }
  });

  return {
    ok,
    skillsDir,
    strict,
    tier1,
    tier2
  };
}
