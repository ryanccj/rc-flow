import fs from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'tinyglobby';
import { mergeDeltaMarkdown, pathExists } from '../core/spec-parser.js';
import { recordTelemetry } from '../core/telemetry.js';
import { runLint } from './lint.js';

export interface ArchiveOptions {
  rootDir: string;
  changeId: string;
  dryRun?: boolean;
}

export interface ArchiveResult {
  changeId: string;
  mergedFiles: string[];
  archivePath: string;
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

  const postLint = await runLint({ rootDir });

  await recordTelemetry(rootDir, {
    stage: 'archive',
    changeId: options.changeId,
    durationMs: Date.now() - start,
    exitCode: postLint.ok ? 0 : 1,
    metadata: { mergedFiles: mergedFiles.length }
  });

  return {
    changeId: options.changeId,
    mergedFiles,
    archivePath: archiveRel,
    postLintOk: postLint.ok,
    domainCount: postLint.stats.domains,
    suggestTidy: postLint.stats.domains > 20
  };
}
