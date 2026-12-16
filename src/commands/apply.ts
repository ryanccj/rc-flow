import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'tinyglobby';
import { pathExists } from '../core/spec-parser.js';
import { recordTelemetry } from '../core/telemetry.js';

export type HarnessTool = 'agy' | 'claude' | 'codex' | 'copilot';

export interface ApplyOptions {
  rootDir: string;
  changeId: string;
  tool?: HarnessTool;
  model?: string;
  dryRun?: boolean;
}

export interface ApplyPlan {
  changeId: string;
  tool: HarnessTool;
  command: string;
  args: string[];
  prompt: string;
  contextFiles: string[];
}

export async function buildApplyPlan(options: ApplyOptions): Promise<ApplyPlan> {
  const rootDir = path.resolve(options.rootDir);
  const changeDir = path.join(rootDir, 'specs', 'changes', options.changeId);
  if (!(await pathExists(changeDir))) {
    throw new Error(`Change not found: specs/changes/${options.changeId}`);
  }

  const deltaFiles = await glob('delta/*/*.md', { cwd: changeDir, onlyFiles: true });
  const contextFiles = [
    path.join('specs', 'changes', options.changeId, 'proposal.md'),
    path.join('specs', 'changes', options.changeId, 'design.md'),
    path.join('specs', 'changes', options.changeId, 'tasks.md'),
    ...deltaFiles.sort().map((f) => path.join('specs', 'changes', options.changeId, f))
  ];

  // Filter to existing files
  const existingFiles: string[] = [];
  for (const rel of contextFiles) {
    if (await pathExists(path.join(rootDir, rel))) {
      existingFiles.push(rel);
    }
  }

  const isBug = options.changeId.startsWith('bug-');
  const prompt = [
    `Apply rc-flow change "${options.changeId}" in a fresh context following the rc-apply skill.`,
    `Mode: ${isBug ? 'BUGFIX (reproduce with a failing test BEFORE touching production code)' : 'FEATURE (per-task L1 TDD, one verifiable unit at a time)'}.`,
    `Read ONLY these change artifacts first:`,
    ...existingFiles.map((f) => `- ${f}`),
    `Requirements:`,
    `1. Follow tasks.md in order; do not start the next L1 task until the current one is green.`,
    `2. Annotate every test file covering a requirement with "# Covers: <SPEC-ID>" (or "// Covers: <SPEC-ID>").`,
    `3. Log any out-of-scope discoveries via "rc finding" instead of expanding scope.`,
    `4. Finish with "rc lint --change ${options.changeId}" and verify L2/L3 items.`
  ].join('\n');

  const tool: HarnessTool = options.tool ?? 'agy';
  let command: string;
  let args: string[];

  switch (tool) {
    case 'agy':
      command = 'agy';
      args = ['--mode', 'accept-edits'];
      if (options.model) args.push('--model', options.model);
      args.push('-i', prompt);
      break;
    case 'claude':
      command = 'claude';
      args = [];
      if (options.model) args.push('--model', options.model);
      args.push(prompt);
      break;
    case 'codex':
      command = 'codex';
      args = [];
      if (options.model) args.push('--model', options.model);
      args.push(prompt);
      break;
    case 'copilot':
      command = 'copilot';
      args = [];
      if (options.model) args.push('--model', options.model);
      args.push('-i', prompt);
      break;
  }

  return {
    changeId: options.changeId,
    tool,
    command,
    args,
    prompt,
    contextFiles: existingFiles
  };
}

export async function runApply(options: ApplyOptions): Promise<{
  plan: ApplyPlan;
  exitCode: number;
}> {
  const start = Date.now();
  const rootDir = path.resolve(options.rootDir);
  const plan = await buildApplyPlan(options);

  if (options.dryRun) {
    return { plan, exitCode: 0 };
  }

  // Write fresh-context bundle snapshot for traceability
  const bundleDir = path.join(rootDir, '.rc-flow', 'apply-bundles');
  await fs.mkdir(bundleDir, { recursive: true });
  await fs.writeFile(
    path.join(bundleDir, `${options.changeId}.prompt.txt`),
    plan.prompt,
    'utf8'
  );

  const exitCode = await new Promise<number>((resolve) => {
    const child = spawn(plan.command, plan.args, {
      cwd: rootDir,
      stdio: 'inherit'
    });
    child.on('error', () => resolve(127));
    child.on('close', (code) => resolve(code ?? 0));
  });

  await recordTelemetry(rootDir, {
    stage: 'apply',
    changeId: options.changeId,
    tool: plan.tool,
    model: options.model,
    durationMs: Date.now() - start,
    exitCode
  });

  return { plan, exitCode };
}
