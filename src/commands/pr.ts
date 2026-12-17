import fs from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'tinyglobby';
import {
  hasValidMigrationSection,
  parseSpecEntries,
  parseTasksFile,
  parseTestPlanEntries,
  pathExists
} from '../core/spec-parser.js';
import { formatIssueRef, parseChangeId } from '../core/spec-schema.js';
import { recordTelemetry } from '../core/telemetry.js';
import { runLint } from './lint.js';

export interface PrOptions {
  rootDir: string;
  changeId: string;
  write?: boolean;
}

export interface PrResult {
  changeId: string;
  commitTitle: string;
  markdown: string;
  lintOk: boolean;
  warnings: string[];
  writtenPath?: string;
}

function extractSection(content: string, headingRegex: RegExp): string {
  const lines = content.split(/\r?\n/);
  const idx = lines.findIndex((l) => headingRegex.test(l.trim()));
  if (idx === -1) return '';
  const body: string[] = [];
  for (let i = idx + 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (/^##\s+/.test(line.trim())) break;
    if (line.trim().startsWith('<!--')) continue;
    body.push(line);
  }
  return body.join('\n').trim();
}

export async function runPr(options: PrOptions): Promise<PrResult> {
  const start = Date.now();
  const rootDir = path.resolve(options.rootDir);
  const changeDir = path.join(rootDir, 'specs', 'changes', options.changeId);
  if (!(await pathExists(changeDir))) {
    throw new Error(`Change not found: specs/changes/${options.changeId}`);
  }

  const lintReport = await runLint({ rootDir, changeId: options.changeId });
  const uncoveredL1Warnings = lintReport.warnings.filter((w) => w.code === 'UNCOVERED_L1_SPEC');
  const prLintOk = lintReport.ok && uncoveredL1Warnings.length === 0;
  const warnings: string[] = [];

  for (const w of lintReport.warnings) {
    const loc = w.line ? `${w.file}:${w.line}` : w.file;
    warnings.push(`[${w.code}] ${loc} — ${w.message}`);
  }

  const proposalContent = (await pathExists(path.join(changeDir, 'proposal.md')))
    ? await fs.readFile(path.join(changeDir, 'proposal.md'), 'utf8')
    : '';
  const designContent = (await pathExists(path.join(changeDir, 'design.md')))
    ? await fs.readFile(path.join(changeDir, 'design.md'), 'utf8')
    : '';
  const tasksContent = (await pathExists(path.join(changeDir, 'tasks.md')))
    ? await fs.readFile(path.join(changeDir, 'tasks.md'), 'utf8')
    : '';

  const parsedTasks = parseTasksFile(tasksContent);
  if (parsedTasks.total > 0 && parsedTasks.completed < parsedTasks.total) {
    warnings.push(
      `Incomplete tasks: ${parsedTasks.completed}/${parsedTasks.total} checked in tasks.md.`
    );
  }

  const mig = hasValidMigrationSection(designContent);
  if (!mig.present || !mig.nonEmpty) {
    warnings.push('Missing or empty Migration & Compatibility section in design.md.');
  }

  // Gather delta spec IDs & test tiers
  const deltaSpecs = await glob('delta/*/spec.md', { cwd: changeDir, onlyFiles: true });
  const deltaTests = await glob('delta/*/test.md', { cwd: changeDir, onlyFiles: true });

  const specIds: string[] = [];
  for (const rel of deltaSpecs) {
    const c = await fs.readFile(path.join(changeDir, rel), 'utf8');
    specIds.push(...parseSpecEntries(c, rel).map((e) => e.id));
  }

  const tierCounts = { L1: 0, L2: 0, L3: 0 };
  for (const rel of deltaTests) {
    const c = await fs.readFile(path.join(changeDir, rel), 'utf8');
    for (const t of parseTestPlanEntries(c, rel)) {
      if (!t.removed) tierCounts[t.tier]++;
    }
  }

  // Parse change prefix for conventional commit title
  const parsedChange = parseChangeId(options.changeId);
  const cType = parsedChange?.type ?? 'feat';
  const issueRef = parsedChange?.issueId ? formatIssueRef(parsedChange.issueId) : '';
  const slugWords = (parsedChange?.slug ?? options.changeId).replace(/-/g, ' ');
  const commitTitle = `${cType}: ${slugWords}${issueRef ? ` (${issueRef})` : ''}`;

  const motivation =
    extractSection(proposalContent, /^##\s+Problem\b/i) ||
    '<!-- Summarize motivation and context -->';
  const migrationText =
    extractSection(designContent, /^##\s+Migration\b/i) || '- None documented';

  const lintSummary = prLintOk
    ? lintReport.warnings.length > 0
      ? `PASS (${lintReport.warnings.length} non-blocking warning(s))`
      : 'PASS'
    : `FAIL (${lintReport.errors.length} error(s), ${uncoveredL1Warnings.length} uncovered L1, ${lintReport.warnings.length} total warning(s))`;

  const markdown = [
    `# ${commitTitle}`,
    '',
    '## Summary',
    motivation,
    '',
    '## Change Traceability',
    `- **Change ID**: \`${options.changeId}\``,
    issueRef ? `- **Issue**: ${issueRef}` : '- **Issue**: N/A',
    `- **Spec IDs**: ${specIds.length > 0 ? specIds.map((id) => `\`${id}\``).join(', ') : 'None declared'}`,
    `- **Tasks**: ${parsedTasks.completed}/${parsedTasks.total} completed`,
    `- **\`rc lint\`**: ${lintSummary}`,
    '',
    '## Verification Matrix',
    `- [ ] **L1 (Unit / Mock Integration)**: ${tierCounts.L1} requirement(s) in delta \`test.md\``,
    `- [ ] **L2 (E2E / API / Playwright / K8s)**: ${tierCounts.L2} requirement(s) in delta \`test.md\``,
    `- [ ] **L3 (Hardware / Manual)**: ${tierCounts.L3} requirement(s) in delta \`test.md\``,
    '',
    '## Migration & Compatibility',
    migrationText,
    '',
    '## Suggested Conventional Commit',
    '```text',
    commitTitle,
    '',
    `Change-Id: ${options.changeId}`,
    specIds.length > 0 ? `Specs: ${specIds.join(', ')}` : 'Specs: none',
    '```',
    ''
  ].join('\n');

  let writtenPath: string | undefined;
  if (options.write) {
    const outPath = path.join(changeDir, 'pr-draft.md');
    await fs.writeFile(outPath, markdown, 'utf8');
    writtenPath = path.relative(rootDir, outPath);
  }

  await recordTelemetry(rootDir, {
    stage: 'pr',
    changeId: options.changeId,
    durationMs: Date.now() - start,
    exitCode: prLintOk ? 0 : 1
  });

  return {
    changeId: options.changeId,
    commitTitle,
    markdown,
    lintOk: prLintOk,
    warnings,
    writtenPath
  };
}
