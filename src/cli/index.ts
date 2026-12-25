import chalk from 'chalk';
import { Command } from 'commander';
import { runApply, type HarnessTool } from '../commands/apply.js';
import { runArchive } from '../commands/archive.js';
import {
  listFindings,
  runCloseFinding,
  runFinding,
  type ClosedFindingStatus
} from '../commands/finding.js';
import { runInit } from '../commands/init.js';
import { runLink } from '../commands/link.js';
import { runLint } from '../commands/lint.js';
import { runNewChange } from '../commands/new.js';
import { runPr } from '../commands/pr.js';
import { runStatus } from '../commands/status.js';
import type { ChangeType } from '../core/spec-schema.js';

export function buildProgram(): Command {
  const program = new Command();

  program
    .name('rc')
    .description('rc-flow: Dual-track Spec-Driven Engineering & Empirical Research CLI')
    .version('0.1.0');

  program
    .command('init')
    .description('Scaffold specs/, AGENTS.md, .agents/skills/, and cross-harness symlinks')
    .option('-d, --dir <path>', 'Target project root directory', process.cwd())
    .option('--skills <mode>', 'Skills bundle to install: all | core', 'all')
    .option('-f, --force', 'Overwrite existing templates and conflicting links', false)
    .action(async (opts: { dir: string; skills: 'all' | 'core'; force: boolean }) => {
      const res = await runInit({ rootDir: opts.dir, skills: opts.skills, force: opts.force });
      console.log(chalk.green('Initialized rc-flow workspace.'));
      if (res.createdDirs.length > 0) {
        console.log(`  Directories created: ${res.createdDirs.join(', ')}`);
      }
      if (res.createdFiles.length > 0) {
        console.log(`  Files created: ${res.createdFiles.join(', ')}`);
      }
      console.log(`  Skills installed (${res.installedSkills.length}): ${res.installedSkills.join(', ')}`);
      for (const link of res.links) {
        const tag =
          link.state === 'ok'
            ? chalk.green('OK')
            : link.state === 'conflict-cycle'
              ? chalk.red(link.state.toUpperCase())
              : chalk.yellow(link.state.toUpperCase());
        console.log(`  [${tag}] ${link.harness}: ${link.linkPath} (${link.detail})`);
      }
      for (const warn of res.gitignoreWarnings) {
        console.log(chalk.yellow(`  WARN [${warn.code}] ${warn.message}`));
      }
      if (res.links.some((l) => l.state === 'conflict-cycle')) {
        console.log(
          chalk.red(
            'Refused to modify reverse/circular symlinks to prevent data loss. Resolve the [CONFLICT-CYCLE] items above and re-run `rc link`.'
          )
        );
        process.exitCode = 1;
      }
    });

  program
    .command('link')
    .description('Create or audit granular cross-harness symlinks (Claude Code, Copilot, Codex, Antigravity)')
    .option('-d, --dir <path>', 'Target project root directory', process.cwd())
    .option('--check', 'Check link integrity without modifying files', false)
    .option('-f, --force', 'Replace conflicting files with symlinks', false)
    .action(async (opts: { dir: string; check: boolean; force: boolean }) => {
      const res = await runLink({ rootDir: opts.dir, check: opts.check, force: opts.force });
      for (const s of res.statuses) {
        const tag = s.state === 'ok' ? chalk.green('OK') : chalk.red(s.state.toUpperCase());
        console.log(`[${tag}] ${s.harness}: ${s.linkPath} — ${s.detail}`);
      }
      for (const warn of res.gitignoreWarnings) {
        console.log(chalk.yellow(`WARN [${warn.code}] ${warn.message}`));
      }
      if (!res.ok) process.exitCode = 1;
    });

  program
    .command('new')
    .description('Scaffold a new issue-aligned change under specs/changes/<type>-<id>-<slug>/')
    .argument('<type>', 'Change type: feat | bug | refactor | chore | perf | test | research')
    .argument('<id>', 'Issue number or ticket key (e.g. 123, AIAVI-123)')
    .argument('<slug>', 'Short kebab-case description')
    .option('--domain <name>', 'Initial delta domain folder name', 'core')
    .option(
      '-f, --finding <ids>',
      'Comma-separated finding IDs this change resolves (e.g. F-001,F-002)',
      (val: string, prev: string[]) => [...prev, ...val.split(',')],
      [] as string[]
    )
    .option('-d, --dir <path>', 'Target project root directory', process.cwd())
    .action(
      async (
        type: ChangeType,
        id: string,
        slug: string,
        opts: { domain: string; finding: string[]; dir: string }
      ) => {
        const res = await runNewChange({
          rootDir: opts.dir,
          type,
          id,
          slug,
          domain: opts.domain,
          findings: opts.finding.length > 0 ? opts.finding : undefined
        });
        console.log(chalk.green(`Created change: ${res.changeId}`));
        for (const f of res.files) {
          console.log(`  + ${f}`);
        }
      }
    );

  program
    .command('lint')
    .description('Run deterministic structural checks on specs/, Spec IDs, # Covers:, migrations, and skills')
    .option('-d, --dir <path>', 'Target project root directory', process.cwd())
    .option('-c, --change <id>', 'Scope change checks to one change ID')
    .option('--strict', 'Fail on warnings as well as errors', false)
    .option('--json', 'Output JSON report', false)
    .action(async (opts: { dir: string; change?: string; strict: boolean; json: boolean }) => {
      const report = await runLint({
        rootDir: opts.dir,
        changeId: opts.change,
        strict: opts.strict
      });

      if (opts.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        for (const err of report.errors) {
          const loc = err.line ? `${err.file}:${err.line}` : err.file;
          console.log(chalk.red(`ERROR [${err.code}] ${loc} — ${err.message}`));
        }
        for (const warn of report.warnings) {
          const loc = warn.line ? `${warn.file}:${warn.line}` : warn.file;
          console.log(chalk.yellow(`WARN  [${warn.code}] ${loc} — ${warn.message}`));
        }
        const s = report.stats;
        console.log(
          `\nSummary: ${s.domains} domain(s), ${s.activeChanges} active change(s), ` +
            `${s.specIds} spec ID(s) (${s.removedSpecIds} REMOVED), ` +
            `L1 coverage ${s.coveredL1Items}/${s.l1TestItems}, L2 coverage ${s.coveredL2Items}/${s.l2TestItems}, ${s.skillsChecked} skill(s) checked.`
        );
        console.log(
          report.ok
            ? chalk.green('rc lint PASSED')
            : chalk.red(`rc lint FAILED (${report.errors.length} errors, ${report.warnings.length} warnings)`)
        );
      }

      if (!report.ok) process.exitCode = 1;
    });

  program
    .command('apply')
    .description('Launch a fresh-context agent session scoped strictly to a change bundle')
    .argument('<change-id>', 'Change directory name under specs/changes/')
    .option('-t, --tool <harness>', 'Harness CLI: agy | claude | codex | copilot', 'agy')
    .option('-m, --model <model>', 'Model override passed to harness CLI')
    .option('--dry-run', 'Print the command and context prompt without launching', false)
    .option('-d, --dir <path>', 'Target project root directory', process.cwd())
    .action(
      async (
        changeId: string,
        opts: { tool: HarnessTool; model?: string; dryRun: boolean; dir: string }
      ) => {
        const res = await runApply({
          rootDir: opts.dir,
          changeId,
          tool: opts.tool,
          model: opts.model,
          dryRun: opts.dryRun
        });
        if (opts.dryRun) {
          console.log(chalk.cyan(`Command: ${res.plan.command} ${res.plan.args.slice(0, -1).join(' ')} "<prompt>"`));
          console.log(chalk.cyan(`Context files: ${res.plan.contextFiles.join(', ')}`));
          console.log('\n--- Prompt ---\n' + res.plan.prompt);
        }
        if (res.exitCode !== 0) process.exitCode = res.exitCode;
      }
    );

  program
    .command('pr')
    .description('Verify change readiness and generate a Conventional Commit + PR/MR draft')
    .argument('<change-id>', 'Change directory name under specs/changes/')
    .option('-w, --write', 'Write draft to specs/changes/<change-id>/pr-draft.md', false)
    .option('-d, --dir <path>', 'Target project root directory', process.cwd())
    .action(async (changeId: string, opts: { write: boolean; dir: string }) => {
      const res = await runPr({ rootDir: opts.dir, changeId, write: opts.write });
      for (const w of res.warnings) {
        console.error(chalk.yellow(`WARN: ${w}`));
      }
      if (res.writtenPath) {
        console.log(chalk.green(`Wrote PR draft to ${res.writtenPath}`));
      } else {
        console.log(res.markdown);
      }
      if (!res.lintOk) process.exitCode = 1;
    });

  program
    .command('archive')
    .description('Merge delta spec.md & test.md into specs/domains/ and move change to specs/archive/')
    .argument('<change-id>', 'Change directory name under specs/changes/')
    .option('--dry-run', 'Preview archive actions without modifying files', false)
    .option('-d, --dir <path>', 'Target project root directory', process.cwd())
    .action(async (changeId: string, opts: { dryRun: boolean; dir: string }) => {
      const res = await runArchive({ rootDir: opts.dir, changeId, dryRun: opts.dryRun });
      const prefix = opts.dryRun ? '[DRY-RUN] ' : '';
      console.log(chalk.green(`${prefix}Archived ${res.changeId} -> ${res.archivePath}`));
      for (const f of res.mergedFiles) {
        console.log(`  merged: ${f}`);
      }
      for (const af of res.archivedFindings) {
        console.log(
          chalk.green(`  ${prefix}archived finding: ${af.id} (${af.fromPath} -> ${af.toPath})`)
        );
      }
      for (const sf of res.skippedFindings) {
        console.log(chalk.yellow(`  ${prefix}skipped finding: ${sf.id} (${sf.detail})`));
      }
      if (res.suggestTidy) {
        console.log(
          chalk.yellow(
            `Note: You now have ${res.domainCount} domains (>20). Consider running the rc-tidy skill.`
          )
        );
      }
      if (!res.postLintOk) {
        console.log(chalk.red('Post-archive `rc lint` reported errors. Run `rc lint` for details.'));
        process.exitCode = 1;
      }
    });

  program
    .command('status')
    .description('Display active changes, domains, findings, and research runs')
    .option('-d, --dir <path>', 'Target project root directory', process.cwd())
    .action(async (opts: { dir: string }) => {
      const s = await runStatus(opts.dir);
      if (!s.initialized) {
        console.log(chalk.yellow('Workspace not initialized. Run `rc init` first.'));
        return;
      }
      console.log(chalk.bold('rc-flow Status'));
      console.log(`  Domains (${s.domains.length}): ${s.domains.join(', ') || 'none'}`);
      if (s.suggestTidy) {
        console.log(chalk.yellow('  ⚠ Domain count exceeds 20 — consider running `rc-tidy`.'));
      }
      console.log(`  Active changes (${s.changes.length}):`);
      for (const c of s.changes) {
        console.log(`    - ${c.id} (${c.completedTasks}/${c.totalTasks} tasks)`);
      }
      const openSummary =
        s.openFindingIds.length > 0
          ? `${s.findings.length} (${s.openFindingIds.join(', ')})`
          : '0';
      console.log(`  Open findings: ${openSummary}`);
      console.log(`  Closed/archived findings: ${s.closedFindings.length}`);
      console.log(`  Research runs: ${s.researchRuns.length}`);
      console.log(`  Archived changes: ${s.archivedCount}`);
    });

  const findingCmd = program
    .command('finding')
    .description('Log, list, or close numbered discoveries in specs/findings/ without expanding scope')
    .argument('[title]', 'Short title of the discovery')
    .option('-i, --issue <id>', 'Related issue ID')
    .option('-c, --change <id>', 'Change ID where discovery occurred')
    .option('-s, --severity <level>', 'low | medium | high', 'medium')
    .option('-d, --dir <path>', 'Target project root directory')
    .action(
      async (
        title: string | undefined,
        opts: { issue?: string; change?: string; severity: 'low' | 'medium' | 'high'; dir?: string }
      ) => {
        if (!title) {
          throw new Error(
            'Missing finding title. Usage: rc finding "<title>" | rc finding list | rc finding close <F-ID>'
          );
        }
        const res = await runFinding({
          rootDir: opts.dir ?? process.cwd(),
          title,
          issue: opts.issue,
          changeId: opts.change,
          severity: opts.severity
        });
        console.log(chalk.green(`Logged finding ${res.id}: ${res.filePath}`));
      }
    );

  findingCmd
    .command('close')
    .description('Close a finding and archive it to specs/findings/archive/')
    .argument('<id>', 'Finding ID (e.g. F-001 or 1)')
    .option('--status <status>', 'Closing status: resolved | wontfix | superseded', 'resolved')
    .option('--by <ref>', 'Change ID, PR, or reference that resolved this finding')
    .option('--note <text>', 'Resolution note appended under ## Resolution')
    .option('--force', 'Update even if finding is already closed', false)
    .option('-d, --dir <path>', 'Target project root directory')
    .action(
      async (
        id: string,
        opts: {
          status: ClosedFindingStatus;
          by?: string;
          note?: string;
          force: boolean;
          dir?: string;
        }
      ) => {
        const rootDir = opts.dir ?? findingCmd.opts<{ dir?: string }>().dir ?? process.cwd();
        const res = await runCloseFinding({
          rootDir,
          id,
          status: opts.status,
          by: opts.by,
          note: opts.note,
          force: opts.force
        });
        const location = res.moved ? `${res.fromPath} -> ${res.toPath}` : res.toPath;
        console.log(chalk.green(`Closed finding ${res.id} [${res.status}]: ${location}`));
      }
    );

  findingCmd
    .command('list')
    .description('List open and/or closed findings in specs/findings/')
    .option('--open', 'Show only open findings', false)
    .option('--closed', 'Show only closed/archived findings', false)
    .option('--all', 'Show all findings (open and closed)', false)
    .option('--json', 'Output JSON array', false)
    .option('-d, --dir <path>', 'Target project root directory')
    .action(
      async (opts: {
        open: boolean;
        closed: boolean;
        all: boolean;
        json: boolean;
        dir?: string;
      }) => {
        const modeCount = Number(opts.open) + Number(opts.closed) + Number(opts.all);
        if (modeCount > 1) {
          throw new Error('Options --open, --closed, and --all are mutually exclusive.');
        }
        const filter: 'open' | 'closed' | 'all' = opts.all
          ? 'all'
          : opts.closed
            ? 'closed'
            : 'open';
        const rootDir = opts.dir ?? findingCmd.opts<{ dir?: string }>().dir ?? process.cwd();
        const all = await listFindings(rootDir);
        const filtered =
          filter === 'all'
            ? all
            : filter === 'open'
              ? all.filter((f) => f.isOpen)
              : all.filter((f) => !f.isOpen);

        if (opts.json) {
          console.log(JSON.stringify(filtered, null, 2));
          return;
        }

        if (filtered.length === 0) {
          const closedCount = all.filter((f) => !f.isOpen).length;
          if (filter === 'open' && closedCount > 0) {
            console.log(
              `No open findings (${closedCount} closed/archived; use --all or --closed to view).`
            );
          } else {
            console.log(`No ${filter === 'all' ? '' : `${filter} `}findings found.`);
          }
          return;
        }

        for (const f of filtered) {
          const badge = f.isOpen ? chalk.yellow(f.status) : chalk.green(f.status);
          const sev = f.severity ? ` [${f.severity}]` : '';
          const by = f.resolvedBy ? ` (by: ${f.resolvedBy})` : '';
          console.log(`${f.id} [${badge}]${sev} ${f.title}${by} — ${f.filePath}`);
        }
      }
    );

  return program;
}

export async function runCli(argv: string[]): Promise<void> {
  const program = buildProgram();
  await program.parseAsync(argv);
}
