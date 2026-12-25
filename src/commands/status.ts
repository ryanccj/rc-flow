import fs from 'node:fs/promises';
import path from 'node:path';
import { isIgnoredSpecDir, parseTasksFile, pathExists } from '../core/spec-parser.js';
import { listFindings } from './finding.js';

export {
  CLOSED_FINDING_STATUSES,
  FINDING_STATUSES,
  extractResolvedFindingsFromProposal,
  listFindings,
  normalizeFindingId,
  runCloseFinding,
  runFinding,
  type ClosedFindingStatus,
  type CloseFindingOptions,
  type CloseFindingResult,
  type FindingOptions,
  type FindingRecord,
  type FindingStatus,
  type ListFindingsOptions
} from './finding.js';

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
  openFindingIds: string[];
  closedFindings: string[];
  researchRuns: string[];
  archivedCount: number;
  suggestTidy: boolean;
}

async function listSubdirs(dir: string): Promise<string[]> {
  if (!(await pathExists(dir))) return [];
  return (await fs.readdir(dir, { withFileTypes: true }))
    .filter((d) => d.isDirectory() && !isIgnoredSpecDir(d.name))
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
      openFindingIds: [],
      closedFindings: [],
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

  const allFindings = await listFindings(absRoot);
  const openRecords = allFindings.filter((f) => f.isOpen);
  const closedRecords = allFindings.filter((f) => !f.isOpen);
  const findings = openRecords.map((f) => f.fileName);
  const openFindingIds = openRecords.map((f) => f.id);
  const closedFindings = closedRecords.map((f) => f.fileName);

  const researchRuns = await listSubdirs(path.join(specsDir, 'research'));
  const archived = await listSubdirs(path.join(specsDir, 'archive'));

  return {
    initialized: true,
    domains,
    changes,
    findings,
    openFindingIds,
    closedFindings,
    researchRuns,
    archivedCount: archived.length,
    suggestTidy: domains.length > 20
  };
}
