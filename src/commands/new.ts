import fs from 'node:fs/promises';
import path from 'node:path';
import {
  CHANGE_TYPES,
  formatIssueRef,
  normalizeIssueId,
  type ChangeType
} from '../core/spec-schema.js';
import { pathExists } from '../core/spec-parser.js';
import { recordTelemetry } from '../core/telemetry.js';

export interface NewChangeOptions {
  rootDir: string;
  type: ChangeType;
  id: string;
  slug: string;
  domain?: string;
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

  const domain = normalizeSlug(options.domain ?? 'core');
  const deltaDomainDir = path.join(changeDir, 'delta', domain);
  await fs.mkdir(deltaDomainDir, { recursive: true });

  const today = new Date().toISOString().slice(0, 10);
  const isBug = options.type === 'bug';
  const isTest = options.type === 'test';

  const proposalContent = `# Proposal: ${changeId}

- **Type**: \`${options.type}\`
- **Issue**: ${issueRef}
- **Date**: ${today}
- **Status**: draft

## Problem & Motivation

<!-- Describe the problem, user/system impact, or research finding motivating this change. -->

## Scope

### In Scope
- 

### Out of Scope
- 

## References
- Issue: ${issueRef}
- Research report (if any): N/A
`;

  const designContent = `# Design: ${changeId}

## Touched Systems & Contracts
<!-- Trace every layer touched (Frontend, Backend, DB, Peripheral Systems, AI Inference, K8s). -->
<!-- Sketch types, signatures, and API/schema boundaries before implementation (architect-first). -->

## Chosen Architecture & Trade-offs
<!-- Compare at least two candidate shapes for non-trivial changes and explain why this shape wins. -->

## Migration & Compatibility
<!-- Mandatory section checked by \`rc lint\`. Replace TBD with concrete steps or explicit "None". -->
- **Database / Schema Migration**: TBD
- **API / Contract Backward Compatibility**: TBD
- **K8s / Deployment Rollout & Rollback Plan**: TBD
`;

  const tasksContent = isBug
    ? `# Tasks: ${changeId}

> Bugfix Mode: Step 1 MUST reproduce the bug with a failing test before touching production code.

- [ ] [L1] Reproduce issue ${issueRef} with a failing test citing \`# Covers: <SPEC-ID>\`
- [ ] [L1] Fix root cause and confirm L1 test suite passes
- [ ] [L2] Verify integration / E2E / K8s behavior against real environment (or mark N/A with rationale)
- [ ] [L1] Run \`rc lint --change ${changeId}\` with zero errors
`
    : isTest
      ? `# Tasks: ${changeId}

> Test Mode: Add or harden automated verification for ${issueRef} without unintended production behavior changes.

- [ ] [L1] Add/update L1 unit tests citing \`# Covers: <SPEC-ID>\` and confirm deterministic pass
- [ ] [L2] Add/run integration / E2E / K8s verification checks against real environment (or mark N/A with rationale)
- [ ] [L3] Record any hardware / manual verification checks (or mark N/A)
- [ ] [L1] Run \`rc lint --change ${changeId}\` with zero errors
`
      : `# Tasks: ${changeId}

> Feature Mode: Implement one verifiable slice at a time. Each L1 unit ends green before starting the next.

- [ ] [L1] Define types/interfaces and initial L1 unit tests citing \`# Covers: <SPEC-ID>\`
- [ ] [L1] Implement core logic until L1 tests pass
- [ ] [L2] Run integration / E2E / K8s verification checks (or mark N/A with rationale)
- [ ] [L3] Complete hardware / manual verification checks (or mark N/A)
- [ ] [L1] Run \`rc lint --change ${changeId}\` with zero errors
`;

  const deltaSpecContent = `# Delta Spec: ${domain} (${changeId})

## ADDED
<!-- Example: - **CORE-A1**: System MUST ... -->

## MODIFIED
<!-- Example: - **CORE-A2**: Updated requirement ... -->

## REMOVED
<!-- Never renumber removed IDs. Mark explicitly as REMOVED. -->
`;

  const deltaTestContent = `# Delta Test Plan: ${domain} (${changeId})

> Tiers: **L1** (unit/mock, autonomous), **L2** (E2E/API/Playwright/K8s), **L3** (hardware/manual).

## ADDED
<!-- Example: - [L1] **CORE-A1**: Unit test verifying ... -->

## MODIFIED

## REMOVED
`;

  const filesToWrite: Array<[string, string]> = [
    [path.join(changeDir, 'proposal.md'), proposalContent],
    [path.join(changeDir, 'design.md'), designContent],
    [path.join(changeDir, 'tasks.md'), tasksContent],
    [path.join(deltaDomainDir, 'spec.md'), deltaSpecContent],
    [path.join(deltaDomainDir, 'test.md'), deltaTestContent]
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
