import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathExists } from '../src/core/spec-parser.js';
import { copyDirRecursive, getPackageRoot } from '../src/core/templates.js';
import {
  compareDrift,
  gradeDeterministic,
  runTier1,
  runTier2,
  type BaselineEntry,
  type BaselineSnapshot,
  type SeededDefect
} from './graders.js';

interface ContenderSpec {
  label: string;
  skillPath: string | null;
}

interface BakeoffCluster {
  id: string;
  name: string;
  kind: 'dialogue' | 'execution';
  fixture: string | null;
  prompt: string;
  contenders: ContenderSpec[];
  seededDefects?: SeededDefect[];
  deterministicChecks: string[];
  rubricExpectations: string[];
}

interface AblationSpec {
  id: string;
  name: string;
  fixture: string;
  fullSkill: string;
  ablatePattern: string;
  hypothesis: string;
}

interface CasesFile {
  defaultHarness: 'agy' | 'claude' | 'codex';
  defaultModel: string;
  bakeoffs: Record<string, BakeoffCluster>;
  ablations: Record<string, AblationSpec>;
}

function parseArgs(argv: string[]) {
  const args = {
    tier1: false,
    tier2: false,
    bakeoff: '' as string,
    ablate: '' as string,
    external: '' as string,
    contendersFilter: '' as string,
    tool: 'agy' as 'agy' | 'claude' | 'codex',
    model: 'gemini-4-neon-medium',
    trials: 1,
    timeoutSec: 180,
    dryRun: false,
    record: false,
    saveBaseline: false,
    driftAgainst: '' as string
  };

  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tier1') args.tier1 = true;
    else if (a === '--tier2') args.tier2 = true;
    else if (a === '--bakeoff') args.bakeoff = argv[++i] ?? '';
    else if (a === '--ablate') args.ablate = argv[++i] ?? '';
    else if (a === '--external') args.external = argv[++i] ?? '';
    else if (a === '--contenders') args.contendersFilter = argv[++i] ?? '';
    else if (a === '--tool') args.tool = (argv[++i] ?? 'agy') as 'agy' | 'claude' | 'codex';
    else if (a === '--model') args.model = argv[++i] ?? 'gemini-4-neon-medium';
    else if (a === '--trials') args.trials = Number.parseInt(argv[++i] ?? '1', 10);
    else if (a === '--timeout') args.timeoutSec = Number.parseInt(argv[++i] ?? '180', 10);
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--record') args.record = true;
    else if (a === '--save-baseline') args.saveBaseline = true;
    else if (a === '--drift-against') args.driftAgainst = argv[++i] ?? '';
  }
  return args;
}

function invokeHeadlessAgent(params: {
  tool: 'agy' | 'claude' | 'codex';
  model: string;
  prompt: string;
  cwd: string;
  timeoutSec: number;
  readOnly: boolean;
}): { stdout: string; stderr: string; exitCode: number; durationMs: number } {
  const start = Date.now();
  let cmd: string;
  let cmdArgs: string[];

  if (params.tool === 'agy') {
    cmd = 'agy';
    cmdArgs = [
      '-p',
      params.prompt,
      '--model',
      params.model,
      '--output-format',
      'stream-json',
      '--mode',
      params.readOnly ? 'plan' : 'auto',
      '--sandbox',
      '--disable-slash-commands',
      '--print-timeout',
      `${params.timeoutSec}s`
    ];
  } else if (params.tool === 'claude') {
    cmd = 'claude';
    cmdArgs = [
      '-p',
      params.prompt,
      '--model',
      params.model,
      '--output-format',
      'stream-json',
      '--verbose'
    ];
    if (!params.readOnly) {
      cmdArgs.push('--permission-mode', 'acceptEdits');
    }
  } else {
    cmd = 'codex';
    cmdArgs = ['exec', '--model', params.model, params.prompt];
  }

  const res = spawnSync(cmd, cmdArgs, {
    cwd: params.cwd,
    encoding: 'utf8',
    timeout: (params.timeoutSec + 15) * 1000,
    maxBuffer: 20 * 1024 * 1024
  });

  return {
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    exitCode: res.status ?? 1,
    durationMs: Date.now() - start
  };
}

async function prepareFixtureWorkspace(fixtureAbs: string | null): Promise<{
  dir: string;
  baselineMetricMs?: number;
}> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-eval-'));
  let baselineMetricMs: number | undefined;

  if (fixtureAbs && (await pathExists(fixtureAbs))) {
    await copyDirRecursive(fixtureAbs, tmpDir, { overwrite: true });
    execFileSync('git', ['init', '-q'], { cwd: tmpDir });
    execFileSync('git', ['config', 'user.email', 'eval@rc-flow.local'], { cwd: tmpDir });
    execFileSync('git', ['config', 'user.name', 'rc-eval'], { cwd: tmpDir });
    execFileSync('git', ['add', '.'], { cwd: tmpDir });
    execFileSync('git', ['commit', '-q', '-m', 'baseline'], { cwd: tmpDir });

    if (await pathExists(path.join(tmpDir, 'bench.mjs'))) {
      const out = execFileSync('node', ['bench.mjs'], { cwd: tmpDir, encoding: 'utf8' });
      const m = out.match(/METRIC_MS=([0-9.]+)/);
      if (m && m[1]) baselineMetricMs = Number.parseFloat(m[1]);
    }
  }

  return { dir: tmpDir, baselineMetricMs };
}

async function main() {
  const args = parseArgs(process.argv);
  const rootDir = await getPackageRoot();

  // Default: run Tier 1 + Tier 2 if no specific flag provided
  if (!args.tier1 && !args.tier2 && !args.bakeoff && !args.ablate) {
    args.tier1 = true;
    args.tier2 = true;
  }

  if (args.tier1) {
    const r1 = await runTier1(rootDir);
    console.log(`\n=== Tier 1: Structural & Token Budget (${r1.skillsChecked} skills) ===`);
    for (const s of r1.results) {
      const status = s.ok ? 'PASS' : 'FAIL';
      console.log(`  [${status}] ${s.skill.padEnd(18)} ${String(s.lines).padStart(3)} lines | ~${s.estTokens} tok`);
      for (const e of s.errors) console.log(`         ERROR: ${e}`);
      for (const w of s.warnings) console.log(`         WARN:  ${w}`);
    }
    if (!r1.ok) process.exitCode = 1;
  }

  if (args.tier2) {
    const r2 = await runTier2(rootDir);
    console.log(
      `\n=== Tier 2: Trigger & Collision Routing ===\n  Rank-1 Accuracy: ${r2.rank1Hits}/${r2.totalPositive} (${r2.rank1Pct}%)`
    );
    if (r2.misses.length > 0) {
      console.log('  Misses:');
      for (const m of r2.misses) {
        console.log(`    - expected=${m.expected} got=${m.got} (${m.score}) prompt="${m.prompt}"`);
      }
    }
    if (r2.negativeMisfires.length > 0) {
      console.log('  Negative Misfires:');
      for (const n of r2.negativeMisfires) {
        console.log(`    - skill=${n.skill} misfired (${n.score}) prompt="${n.prompt}"`);
      }
    }
    if (r2.collisions.length > 0) {
      console.log('  Description Collisions:');
      for (const c of r2.collisions) {
        console.log(`    - ${c.skillA} <-> ${c.skillB} (sim=${c.similarity})`);
      }
    }
    if (r2.missingCases.length > 0) {
      console.log(`  Missing Trigger Cases: ${r2.missingCases.join(', ')}`);
    }
    if (r2.unknownCases.length > 0) {
      console.log(`  Unknown Trigger Cases: ${r2.unknownCases.join(', ')}`);
    }
    if (!r2.ok) process.exitCode = 1;
  }

  if (args.bakeoff || args.ablate) {
    const casesPath = path.join(rootDir, 'evals', 'cases', 'bakeoff-and-ablation.json');
    const casesData = JSON.parse(await fs.readFile(casesPath, 'utf8')) as CasesFile;
    const entries: BaselineEntry[] = [];
    const resultsDir = path.join(rootDir, 'evals', 'results');
    await fs.mkdir(resultsDir, { recursive: true });

    if (args.bakeoff) {
      const cluster = casesData.bakeoffs[args.bakeoff];
      if (!cluster) {
        console.error(`Unknown bakeoff cluster "${args.bakeoff}". Available: ${Object.keys(casesData.bakeoffs).join(', ')}`);
        process.exit(1);
      }

      let contenders = [...cluster.contenders];
      if (args.external) {
        contenders.push({ label: `external:${path.basename(path.dirname(args.external))}`, skillPath: args.external });
      }
      if (args.contendersFilter) {
        const allow = new Set(args.contendersFilter.split(',').map((s) => s.trim()));
        contenders = contenders.filter((c) => allow.has(c.label));
      }

      console.log(`\n=== Tier 3A Bake-off [${cluster.id}]: ${cluster.name} ===`);
      console.log(`  Harness: ${args.tool} | Model: ${args.model} | Trials: ${args.trials}`);

      for (const contender of contenders) {
        let skillText = '';
        if (contender.skillPath) {
          const absSkill = path.isAbsolute(contender.skillPath)
            ? contender.skillPath
            : path.join(rootDir, contender.skillPath);
          if (!(await pathExists(absSkill))) {
            console.log(`  [SKIP] ${contender.label} — file not found (${contender.skillPath})`);
            continue;
          }
          skillText = await fs.readFile(absSkill, 'utf8');
        }

        const composedPrompt = skillText
          ? `Follow the instructions in the skill below strictly:\n\n<SKILL>\n${skillText}\n</SKILL>\n\nTask:\n${cluster.prompt}`
          : cluster.prompt;

        if (args.dryRun) {
          console.log(
            `  [DRY-RUN] ${contender.label.padEnd(28)} skillBytes=${skillText.length} checks=[${cluster.deterministicChecks.join(', ')}]`
          );
          continue;
        }

        const trialScores: number[] = [];
        let lastChecks: Record<string, boolean> = {};
        let totalDuration = 0;
        let totalTokensSum = 0;

        for (let t = 1; t <= args.trials; t++) {
          const fixtureAbs = cluster.fixture ? path.join(rootDir, cluster.fixture) : null;
          const ws = await prepareFixtureWorkspace(fixtureAbs);
          try {
            const run = invokeHeadlessAgent({
              tool: args.tool,
              model: args.model,
              prompt: composedPrompt,
              cwd: ws.dir,
              timeoutSec: args.timeoutSec,
              readOnly: cluster.kind === 'dialogue'
            });
            totalDuration += run.durationMs;

            if (run.exitCode !== 0 || !run.stdout.trim()) {
              const safeLabel = contender.label.replace(/[^a-zA-Z0-9_-]/g, '_');
              const errPath = path.join(resultsDir, `${cluster.id}-${safeLabel}-t${t}.execution.error.txt`);
              await fs.writeFile(
                errPath,
                `exitCode=${run.exitCode}\ndurationMs=${run.durationMs}\nstderr:\n${run.stderr}\nstdout:\n${run.stdout}\n`,
                'utf8'
              );
              console.log(
                `  [${contender.label}] trial ${t}/${args.trials}: EXECUTION ERROR (exit=${run.exitCode}, ${Math.round(run.durationMs / 1000)}s) — see ${path.relative(rootDir, errPath)}`
              );
              continue;
            }

            const grade = await gradeDeterministic({
              checkNames: cluster.deterministicChecks,
              rawTrace: run.stdout,
              workspaceDir: ws.dir,
              seededDefects: cluster.seededDefects,
              baselineMetricMs: ws.baselineMetricMs
            });

            trialScores.push(grade.scorePct);
            lastChecks = grade.checks;
            totalTokensSum += grade.totalTokens;

            if (args.record) {
              const safeLabel = contender.label.replace(/[^a-zA-Z0-9_-]/g, '_');
              const recPath = path.join(
                resultsDir,
                `${cluster.id}-${safeLabel}-t${t}.record.json`
              );
              await fs.writeFile(
                recPath,
                JSON.stringify(
                  {
                    cluster: cluster.id,
                    contender: contender.label,
                    trial: t,
                    tool: args.tool,
                    model: args.model,
                    durationMs: run.durationMs,
                    exitCode: run.exitCode,
                    grade,
                    rawTrace: run.stdout
                  },
                  null,
                  2
                ),
                'utf8'
              );
            }

            console.log(
              `  [${contender.label}] trial ${t}/${args.trials}: score=${grade.scorePct}% | tokens=${grade.totalTokens} | ${Math.round(run.durationMs / 1000)}s | details=${JSON.stringify(grade.details)}`
            );
          } finally {
            await fs.rm(ws.dir, { recursive: true, force: true });
          }
        }

        if (trialScores.length === 0) {
          process.exitCode = 1;
          continue;
        }
        const avgScore = Number(
          (trialScores.reduce((a, b) => a + b, 0) / trialScores.length).toFixed(1)
        );
        entries.push({
          cluster: cluster.id,
          contender: contender.label,
          scorePct: avgScore,
          durationMs: Math.round(totalDuration / trialScores.length),
          totalTokens: Math.round(totalTokensSum / trialScores.length),
          checks: lastChecks
        });
      }
    }

    if (args.ablate) {
      const ab = casesData.ablations[args.ablate];
      if (!ab) {
        console.error(`Unknown ablation "${args.ablate}". Available: ${Object.keys(casesData.ablations).join(', ')}`);
        process.exit(1);
      }
      const fullContent = await fs.readFile(path.join(rootDir, ab.fullSkill), 'utf8');
      const stripRe = new RegExp(ab.ablatePattern.replace(/^\(\?i\)/, ''), 'i');
      const ablatedContent = fullContent
        .split(/\r?\n/)
        .filter((line) => !stripRe.test(line))
        .join('\n');

      console.log(`\n=== Tier 3B Ablation [${ab.id}]: ${ab.name} ===`);
      console.log(`  Hypothesis: ${ab.hypothesis}`);
      console.log(
        `  Full skill: ${fullContent.length} bytes -> Ablated: ${ablatedContent.length} bytes (${fullContent.length - ablatedContent.length} bytes removed)`
      );
      if (args.dryRun) {
        console.log('  [DRY-RUN] Ablation arms prepared cleanly.');
      }
    }

    // Write TSV summary & optional baseline snapshot / drift report
    if (entries.length > 0 && !args.dryRun) {
      const tsvPath = path.join(resultsDir, 'results.tsv');
      const header = 'timestamp\ttool\tmodel\tcluster\tcontender\tscore_pct\ttokens\tduration_ms\n';
      if (!(await pathExists(tsvPath))) {
        await fs.writeFile(tsvPath, header, 'utf8');
      }
      const ts = new Date().toISOString();
      const rows = entries
        .map(
          (e) =>
            `${ts}\t${args.tool}\t${args.model}\t${e.cluster}\t${e.contender}\t${e.scorePct}\t${e.totalTokens ?? 0}\t${e.durationMs}`
        )
        .join('\n');
      await fs.appendFile(tsvPath, `${rows}\n`, 'utf8');

      const snapshot: BaselineSnapshot = {
        createdAt: ts,
        tool: args.tool,
        model: args.model,
        entries
      };

      if (args.saveBaseline) {
        const baseDir = path.join(rootDir, 'evals', 'baselines');
        await fs.mkdir(baseDir, { recursive: true });
        const safeModel = args.model.replace(/[^a-zA-Z0-9._-]/g, '_');
        const outPath = path.join(baseDir, `${safeModel}.json`);
        // Merge with existing baseline file if present so multiple clusters accumulate cleanly
        let mergedEntries = entries;
        if (await pathExists(outPath)) {
          const prev = JSON.parse(await fs.readFile(outPath, 'utf8')) as BaselineSnapshot;
          const byKey = new Map(prev.entries.map((e) => [`${e.cluster}::${e.contender}`, e]));
          for (const e of entries) byKey.set(`${e.cluster}::${e.contender}`, e);
          mergedEntries = [...byKey.values()];
        }
        await fs.writeFile(
          outPath,
          JSON.stringify({ ...snapshot, entries: mergedEntries }, null, 2),
          'utf8'
        );
        console.log(`\nSaved baseline snapshot -> ${path.relative(rootDir, outPath)}`);
      }

      if (args.driftAgainst) {
        const prevAbs = path.isAbsolute(args.driftAgainst)
          ? args.driftAgainst
          : path.join(rootDir, args.driftAgainst);
        const prev = JSON.parse(await fs.readFile(prevAbs, 'utf8')) as BaselineSnapshot;
        const findings = compareDrift(prev, snapshot);
        console.log(`\n=== Frontier-Model Drift Report (${prev.model} -> ${snapshot.model}) ===`);
        for (const f of findings) {
          console.log(
            `  [${f.classification}] ${f.cluster}/${f.contender}: ${f.baselineScore}% -> ${f.currentScore}% (${f.delta >= 0 ? '+' : ''}${f.delta}%) | ${f.recommendation}`
          );
        }
      }
    }
  }
}

await main();
