import fs from 'node:fs/promises';
import path from 'node:path';
import {
  CHANGE_TYPES,
  formatIssueRef,
  normalizeIssueId,
  type ChangeType
} from '../core/spec-schema.js';
import { parseDomainRegistry, pathExists } from '../core/spec-parser.js';
import { recordTelemetry } from '../core/telemetry.js';
import { loadChangeTemplate, renderTemplate } from '../core/templates.js';
import { normalizeFindingId } from './finding.js';

export interface NewChangeOptions {
  rootDir: string;
  type: ChangeType;
  id: string;
  slug: string;
  domain?: string;
  findings?: string[];
}

export interface NewChangeResult {
  changeId: string;
  changeDir: string;
  files: string[];
}

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function resolveDomainCode(rootDir: string, domain: string): Promise<string> {
  const specsReadme = path.join(rootDir, 'specs', 'README.md');
  if (await pathExists(specsReadme)) {
    const content = await fs.readFile(specsReadme, 'utf8');
    const { entries } = parseDomainRegistry(content);
    const matched = entries.find((e) => normalizeSlug(e.domain) === domain);
    if (matched) return matched.code;
  }

  const derived = domain.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 4);
  return derived.length >= 2 ? derived : 'CORE';
}

export async function runNewChange(options: NewChangeOptions): Promise<NewChangeResult> {
  const start = Date.now();
  const rootDir = path.resolve(options.rootDir);

  if (!CHANGE_TYPES.includes(options.type)) {
    throw new Error(`Invalid change type "${options.type}". Allowed: ${CHANGE_TYPES.join(', ')}`);
  }

  const cleanId = normalizeIssueId(options.id);
  const cleanSlug = normalizeSlug(options.slug);
  if (!cleanId || !cleanSlug) {
    throw new Error(
      'Both <id> (numeric issue or ticket key like AIAVI-123) and <slug> (kebab-case) are required.'
    );
  }
  const issueRef = formatIssueRef(cleanId);

  const changeId = `${options.type}-${cleanId}-${cleanSlug}`;
  const changeDir = path.join(rootDir, 'specs', 'changes', changeId);
  if (await pathExists(changeDir)) {
    throw new Error(`Change already exists: specs/changes/${changeId}`);
  }

  const normalizedFindings: string[] = [];
  if (options.findings && options.findings.length > 0) {
    const seen = new Set<string>();
    for (const rawEntry of options.findings) {
      for (const token of rawEntry.split(',')) {
        const trimmed = token.trim();
        if (!trimmed) continue;
        const normalized = normalizeFindingId(trimmed);
        if (!normalized) {
          throw new Error(
            `Invalid finding ID "${trimmed}". Expected format like F-001 or 1.`
          );
        }
        if (!seen.has(normalized)) {
          seen.add(normalized);
          normalizedFindings.push(normalized);
        }
      }
    }
  }
  const resolvesFindings =
    normalizedFindings.length > 0 ? normalizedFindings.join(', ') : 'None';

  const domain = normalizeSlug(options.domain ?? 'core');
  const domainCode = await resolveDomainCode(rootDir, domain);
  const isNewDomain = !(await pathExists(path.join(rootDir, 'specs', 'domains', domain, 'spec.md')));
  const purposeSection = isNewDomain
    ? `## Purpose\n<!-- 1-2 sentences describing what this domain owns. Promoted to specs/domains/${domain}/spec.md on first archive. -->\n\n`
    : '';

  const deltaDomainDir = path.join(changeDir, 'delta', domain);
  await fs.mkdir(deltaDomainDir, { recursive: true });

  const today = new Date().toISOString().slice(0, 10);
  const templateVars: Record<string, string> = {
    changeId,
    type: options.type,
    id: cleanId,
    issueRef,
    slug: cleanSlug,
    date: today,
    domain,
    domainCode,
    purposeSection,
    resolvesFindings
  };

  const [proposalTpl, designTpl, tasksTpl, deltaSpecTpl, deltaTestTpl] = await Promise.all([
    loadChangeTemplate(rootDir, ['proposal.md']),
    loadChangeTemplate(rootDir, ['design.md']),
    loadChangeTemplate(rootDir, [`tasks.${options.type}.md`, 'tasks.md']),
    loadChangeTemplate(rootDir, ['spec.md']),
    loadChangeTemplate(rootDir, ['test.md'])
  ]);

  const filesToWrite: Array<[string, string]> = [
    [path.join(changeDir, 'proposal.md'), renderTemplate(proposalTpl.content, templateVars)],
    [path.join(changeDir, 'design.md'), renderTemplate(designTpl.content, templateVars)],
    [path.join(changeDir, 'tasks.md'), renderTemplate(tasksTpl.content, templateVars)],
    [path.join(deltaDomainDir, 'spec.md'), renderTemplate(deltaSpecTpl.content, templateVars)],
    [path.join(deltaDomainDir, 'test.md'), renderTemplate(deltaTestTpl.content, templateVars)]
  ];

  const created: string[] = [];
  for (const [abs, content] of filesToWrite) {
    await fs.writeFile(abs, content, 'utf8');
    created.push(path.relative(rootDir, abs));
  }

  await recordTelemetry(rootDir, {
    stage: 'new',
    changeId,
    durationMs: Date.now() - start,
    exitCode: 0
  });

  return {
    changeId,
    changeDir: path.relative(rootDir, changeDir),
    files: created
  };
}
