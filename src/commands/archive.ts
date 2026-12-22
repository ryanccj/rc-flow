import fs from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'tinyglobby';
import { mergeDeltaMarkdown, pathExists } from '../core/spec-parser.js';
import { recordTelemetry } from '../core/telemetry.js';
import {
  extractResolvedFindingsFromProposal,
  listFindings,
  runCloseFinding,
  type FindingRecord
} from './finding.js';
import { runLint } from './lint.js';

export interface ArchiveOptions {
  rootDir: string;
  changeId: string;
  dryRun?: boolean;
}

export interface ArchivedFindingSummary {
  id: string;
  fromPath: string;
  toPath: string;
}

export interface SkippedFindingSummary {
  id: string;
  reason: 'not-found' | 'already-closed' | 'archive-collision' | 'error';
  detail: string;
}

export interface ArchiveResult {
  changeId: string;
  mergedFiles: string[];
  archivePath: string;
  archivedFindings: ArchivedFindingSummary[];
  skippedFindings: SkippedFindingSummary[];
  postLintOk: boolean;
  domainCount: number;
  suggestTidy: boolean;
}

export async function runArchive(options: ArchiveOptions): Promise<ArchiveResult> {
  const start = Date.now();
  const rootDir = path.resolve(options.rootDir);
  const changeDir = path.join(rootDir, 'specs', 'changes', options.changeId);
  if (!(await pathExists(changeDir))) {
    throw new Error(`Change not found: specs/changes/${options.changeId}`);
  }

  const today = new Date().toISOString().slice(0, 10);
  const archiveRel = path.join('specs', 'archive', `${today}-${options.changeId}`);
  const archiveAbs = path.join(rootDir, archiveRel);

  if (!options.dryRun && (await pathExists(archiveAbs))) {
    throw new Error(`Archive target already exists: ${archiveRel}`);
  }

  const proposalPath = path.join(changeDir, 'proposal.md');
  const declaredFindingIds = (await pathExists(proposalPath))
    ? extractResolvedFindingsFromProposal(await fs.readFile(proposalPath, 'utf8'))
    : [];

  const deltaFiles = await glob('delta/*/{spec,test}.md', { cwd: changeDir, onlyFiles: true });
  const mergedFiles: string[] = [];

  for (const relDelta of deltaFiles.sort()) {
    const parts = relDelta.split(/[\\/]/);
    const domain = parts[1];
    const fileName = parts[2];
    if (!domain || !fileName) continue;

    const deltaAbs = path.join(changeDir, relDelta);
    const deltaContent = await fs.readFile(deltaAbs, 'utf8');
    const domainDir = path.join(rootDir, 'specs', 'domains', domain);
    const domainFile = path.join(domainDir, fileName);
    const relDomainFile = path.relative(rootDir, domainFile);

    if (!options.dryRun) {
      await fs.mkdir(domainDir, { recursive: true });
      const baseContent = (await pathExists(domainFile))
        ? await fs.readFile(domainFile, 'utf8')
        : `# ${domain}: ${fileName === 'spec.md' ? 'Specification' : 'Test Plan'}\n`;
      const merged = mergeDeltaMarkdown(baseContent, deltaContent, options.changeId);
      await fs.writeFile(domainFile, merged, 'utf8');
    }

    mergedFiles.push(relDomainFile);
  }

  if (!options.dryRun) {
    await fs.mkdir(path.dirname(archiveAbs), { recursive: true });
    await fs.rename(changeDir, archiveAbs);
  }

  const archivedFindings: ArchivedFindingSummary[] = [];
  const skippedFindings: SkippedFindingSummary[] = [];

  if (declaredFindingIds.length > 0) {
    const allFindings = await listFindings(rootDir);
    const findingById = new Map<string, FindingRecord>();
    for (const f of allFindings) {
      const existing = findingById.get(f.id);
      if (!existing || (!existing.isOpen && f.isOpen)) {
        findingById.set(f.id, f);
      }
    }

    for (const fid of declaredFindingIds) {
      const finding = findingById.get(fid);
      if (!finding) {
        skippedFindings.push({
          id: fid,
          reason: 'not-found',
          detail: `Finding ${fid} does not exist in specs/findings/.`
        });
        continue;
      }
      if (!finding.isOpen) {
        skippedFindings.push({
          id: fid,
          reason: 'already-closed',
          detail: `Finding ${fid} is already closed (status: ${finding.status}, path: ${finding.filePath}).`
        });
        continue;
      }

      try {
        const closed = await runCloseFinding({
          rootDir,
          id: fid,
          status: 'resolved',
          by: options.changeId,
          dryRun: options.dryRun
        });
        archivedFindings.push({
          id: closed.id,
          fromPath: closed.fromPath,
          toPath: closed.toPath
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const reason = message.includes('Archive target already exists')
          ? 'archive-collision'
          : 'error';
        skippedFindings.push({
          id: fid,
          reason,
          detail: message
        });
      }
    }
  }

  const postLint = await runLint({ rootDir });

  await recordTelemetry(rootDir, {
    stage: 'archive',
    changeId: options.changeId,
    durationMs: Date.now() - start,
    exitCode: postLint.ok ? 0 : 1,
    metadata: {
      mergedFiles: mergedFiles.length,
      archivedFindings: archivedFindings.length,
      skippedFindings: skippedFindings.length
    }
  });

  return {
    changeId: options.changeId,
    mergedFiles,
    archivePath: archiveRel,
    archivedFindings,
    skippedFindings,
    postLintOk: postLint.ok,
    domainCount: postLint.stats.domains,
    suggestTidy: postLint.stats.domains > 20
  };
}
