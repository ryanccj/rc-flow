import fs from 'node:fs/promises';
import path from 'node:path';
import { parseTasksFile, pathExists } from '../core/spec-parser.js';
import { formatIssueRef } from '../core/spec-schema.js';
import { normalizeSlug } from './new.js';

export interface ChangeSummary {
  id: string;
  completedTasks: number;
  totalTasks: number;
}

export interface StatusReport {
  initialized: boolean;
  domains: string[];
  changes: ChangeSummary[];
  findings: string[];
  researchRuns: string[];
  archivedCount: number;
  suggestTidy: boolean;
}

async function listSubdirs(dir: string): Promise<string[]> {
  if (!(await pathExists(dir))) return [];
  return (await fs.readdir(dir, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

async function listMarkdownFiles(dir: string): Promise<string[]> {
  if (!(await pathExists(dir))) return [];
  return (await fs.readdir(dir, { withFileTypes: true }))
    .filter((d) => d.isFile() && d.name.endsWith('.md'))
    .map((d) => d.name)
    .sort();
}

export async function runStatus(rootDir: string): Promise<StatusReport> {
  const absRoot = path.resolve(rootDir);
  const specsDir = path.join(absRoot, 'specs');
  const initialized = await pathExists(specsDir);
  if (!initialized) {
    return {
      initialized: false,
      domains: [],
      changes: [],
      findings: [],
      researchRuns: [],
      archivedCount: 0,
      suggestTidy: false
    };
  }

  const domains = await listSubdirs(path.join(specsDir, 'domains'));
  const changeDirs = await listSubdirs(path.join(specsDir, 'changes'));
  const changes: ChangeSummary[] = [];

  for (const id of changeDirs) {
    const tasksPath = path.join(specsDir, 'changes', id, 'tasks.md');
    let completedTasks = 0;
    let totalTasks = 0;
    if (await pathExists(tasksPath)) {
      const parsed = parseTasksFile(await fs.readFile(tasksPath, 'utf8'));
      completedTasks = parsed.completed;
      totalTasks = parsed.total;
    }
    changes.push({ id, completedTasks, totalTasks });
  }

  const findings = await listMarkdownFiles(path.join(specsDir, 'findings'));
  const researchRuns = await listSubdirs(path.join(specsDir, 'research'));
  const archived = await listSubdirs(path.join(specsDir, 'archive'));

  return {
    initialized: true,
    domains,
    changes,
    findings,
    researchRuns,
    archivedCount: archived.length,
    suggestTidy: domains.length > 20
  };
}

export interface FindingOptions {
  rootDir: string;
  title: string;
  issue?: string;
  changeId?: string;
  severity?: 'low' | 'medium' | 'high';
}

export async function runFinding(options: FindingOptions): Promise<{
  id: string;
  filePath: string;
}> {
  const absRoot = path.resolve(options.rootDir);
  const findingsDir = path.join(absRoot, 'specs', 'findings');
  await fs.mkdir(findingsDir, { recursive: true });

  const existing = await listMarkdownFiles(findingsDir);
  let maxNum = 0;
  for (const name of existing) {
    const m = name.match(/^F-(\d+)-/);
    if (m && m[1]) {
      maxNum = Math.max(maxNum, Number.parseInt(m[1], 10));
    }
  }

  const nextNum = String(maxNum + 1).padStart(3, '0');
  const id = `F-${nextNum}`;
  const slug = normalizeSlug(options.title) || 'discovery';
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
