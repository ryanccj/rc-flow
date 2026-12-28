import fs from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'tinyglobby';
import {
  CHANGE_DIR_REGEX,
  type LintIssue,
  type LintReport,
  type SpecEntry,
  type TestPlanEntry
} from '../core/spec-schema.js';
import {
  findLegacyRequirementHeadings,
  getGitIgnoredPaths,
  getParentSpecId,
  hasValidMigrationSection,
  isIgnoredSpecDir,
  parseDomainRegistry,
  parseSkillFrontmatter,
  parseSpecEntries,
  parseTasksFile,
  parseTestPlanEntries,
  pathExists,
  resolveSpecEntry,
  scanCoversInProject
} from '../core/spec-parser.js';
import { recordTelemetry } from '../core/telemetry.js';
import {
  extractResolvedFindingsWithLine,
  listFindings,
  type FindingRecord
} from './finding.js';

export interface LintOptions {
  rootDir: string;
  changeId?: string;
  strict?: boolean;
}

export async function runLint(options: LintOptions): Promise<LintReport> {
  const start = Date.now();
  const rootDir = path.resolve(options.rootDir);
  const errors: LintIssue[] = [];
  const warnings: LintIssue[] = [];

  const specsDir = path.join(rootDir, 'specs');
  const hasSpecs = await pathExists(specsDir);

  const registeredCodes = new Set<string>();
  const allSpecEntries: SpecEntry[] = [];
  const allTestEntries: TestPlanEntry[] = [];
  let domainCount = 0;
  let activeChangeCount = 0;

  // 1. Validate specs/README.md capability registry
  if (hasSpecs) {
    const readmePath = path.join(specsDir, 'README.md');
    if (!(await pathExists(readmePath))) {
      errors.push({
        severity: 'error',
        code: 'MISSING_SPECS_README',
        file: 'specs/README.md',
        message: 'specs/README.md domain registry is missing. Run `rc init` to create it.'
      });
    } else {
      const content = await fs.readFile(readmePath, 'utf8');
      const { entries, invalidCodes } = parseDomainRegistry(content);
      for (const bad of invalidCodes) {
        errors.push({
          severity: 'error',
          code: 'INVALID_CAPABILITY_CODE',
          file: 'specs/README.md',
          line: bad.line,
          message: `Capability code "${bad.code}" must be 2-4 uppercase alphanumeric characters.`
        });
      }
      for (const entry of entries) {
        if (registeredCodes.has(entry.code)) {
          errors.push({
            severity: 'error',
            code: 'DUPLICATE_CAPABILITY_CODE',
            file: 'specs/README.md',
            message: `Duplicate capability code "${entry.code}" in domain registry.`
          });
        }
        registeredCodes.add(entry.code);
      }
    }

    // 2. Validate specs/domains/*
    const domainsDir = path.join(specsDir, 'domains');
    if (await pathExists(domainsDir)) {
      const domainEntries = await fs.readdir(domainsDir, { withFileTypes: true });
      const domains = domainEntries
        .filter((d) => d.isDirectory() && !isIgnoredSpecDir(d.name))
        .map((d) => d.name);
      domainCount = domains.length;

      if (domainCount > 20) {
        warnings.push({
          severity: 'warning',
          code: 'DOMAIN_SPRAWL',
          file: 'specs/domains',
          message: `Found ${domainCount} domains (recommended: 10-20). Run the rc-tidy skill to consolidate.`
        });
      }

      const seenDomainIds = new Map<string, SpecEntry>();

      for (const domain of domains) {
        const specFile = path.join(domainsDir, domain, 'spec.md');
        const testFile = path.join(domainsDir, domain, 'test.md');

        if (await pathExists(specFile)) {
          const rel = path.relative(rootDir, specFile);
          const content = await fs.readFile(specFile, 'utf8');
          for (const legacy of findLegacyRequirementHeadings(content)) {
            errors.push({
              severity: 'error',
              code: 'LEGACY_REQUIREMENT_HEADING',
              file: rel,
              line: legacy.line,
              message: `Found OpenSpec-style heading "${legacy.text}". Rewrite as "### <CODE>-A1: <Title>" (permanent Spec ID required for # Covers and archive merging).`
            });
          }
          const parsed = parseSpecEntries(content, rel);
          for (const item of parsed) {
            allSpecEntries.push(item);
            if (registeredCodes.size > 0 && !registeredCodes.has(item.code)) {
              errors.push({
                severity: 'error',
                code: 'UNREGISTERED_CAPABILITY_CODE',
                file: rel,
                line: item.line,
                message: `Spec ID "${item.id}" uses unregistered code "${item.code}". Register it in specs/README.md.`
              });
            }
            const prev = seenDomainIds.get(item.id);
            if (prev) {
              errors.push({
                severity: 'error',
                code: 'DUPLICATE_SPEC_ID',
                file: rel,
                line: item.line,
                message: `Duplicate Spec ID "${item.id}" (already defined in ${prev.file}:${prev.line}).`
              });
            } else {
              seenDomainIds.set(item.id, item);
            }
          }
        }

        if (await pathExists(testFile)) {
          const rel = path.relative(rootDir, testFile);
          const content = await fs.readFile(testFile, 'utf8');
          allTestEntries.push(...parseTestPlanEntries(content, rel));
        }
      }
    }

    // 3. Validate specs/changes/*
    const changesDir = path.join(specsDir, 'changes');
    if (await pathExists(changesDir)) {
      const changeFolders = (await fs.readdir(changesDir, { withFileTypes: true }))
        .filter((d) => d.isDirectory() && !isIgnoredSpecDir(d.name))
        .map((d) => d.name)
        .filter((name) => !options.changeId || name === options.changeId);

      if (options.changeId && changeFolders.length === 0) {
        errors.push({
          severity: 'error',
          code: 'CHANGE_NOT_FOUND',
          file: `specs/changes/${options.changeId}`,
          message: `Specified change "${options.changeId}" does not exist.`
        });
      }

      activeChangeCount = changeFolders.length;

      const findingById = new Map<string, FindingRecord>();
      if (changeFolders.length > 0) {
        const allFindings = await listFindings(rootDir);
        for (const f of allFindings) {
          const existing = findingById.get(f.id);
          if (!existing || (!existing.isOpen && f.isOpen)) {
            findingById.set(f.id, f);
          }
        }
      }

      for (const changeName of changeFolders) {
        const changePath = path.join(changesDir, changeName);
        const relChange = path.relative(rootDir, changePath);

        if (!CHANGE_DIR_REGEX.test(changeName)) {
          warnings.push({
            severity: 'warning',
            code: 'INVALID_CHANGE_NAME',
            file: relChange,
            message: `Change folder "${changeName}" should follow <type>-<id>-<slug> (e.g., feat-123-my-change or feat-AIAVI-123-my-change).`
          });
        }

        // Required files check
        for (const reqFile of ['proposal.md', 'design.md', 'tasks.md']) {
          const absReq = path.join(changePath, reqFile);
          if (!(await pathExists(absReq))) {
            errors.push({
              severity: 'error',
              code: 'MISSING_CHANGE_ARTIFACT',
              file: path.join(relChange, reqFile),
              message: `Missing required change artifact: ${reqFile}`
            });
          }
        }

        // Check proposal.md Resolves Findings references
        const proposalPath = path.join(changePath, 'proposal.md');
        if (await pathExists(proposalPath)) {
          const proposalContent = await fs.readFile(proposalPath, 'utf8');
          const { ids: resolvedIds, line: resolvesLine } =
            extractResolvedFindingsWithLine(proposalContent);
          for (const fid of resolvedIds) {
            const finding = findingById.get(fid);
            if (!finding) {
              warnings.push({
                severity: 'warning',
                code: 'UNKNOWN_FINDING_REF',
                file: path.join(relChange, 'proposal.md'),
                line: resolvesLine,
                message: `proposal.md references unknown finding "${fid}" in Resolves Findings.`
              });
            } else if (!finding.isOpen) {
              warnings.push({
                severity: 'warning',
                code: 'ALREADY_CLOSED_FINDING',
                file: path.join(relChange, 'proposal.md'),
                line: resolvesLine,
                message: `proposal.md references finding "${fid}" which is already closed (status: ${finding.status}).`
              });
            }
          }
        }

        // Check design.md Migration section
        const designPath = path.join(changePath, 'design.md');
        if (await pathExists(designPath)) {
          const designContent = await fs.readFile(designPath, 'utf8');
          const mig = hasValidMigrationSection(designContent);
          if (!mig.present) {
            errors.push({
              severity: 'error',
              code: 'MISSING_MIGRATION_SECTION',
              file: path.join(relChange, 'design.md'),
              message: 'design.md must contain a "## Migration & Compatibility" section (state "None" explicitly if N/A).'
            });
          } else if (!mig.nonEmpty) {
            errors.push({
              severity: 'error',
              code: 'EMPTY_MIGRATION_SECTION',
              file: path.join(relChange, 'design.md'),
              message:
                '"## Migration & Compatibility" in design.md cannot be empty or contain unresolved TBD/TODO placeholders.'
            });
          }
        }

        // Check tasks.md tier tags
        const tasksPath = path.join(changePath, 'tasks.md');
        if (await pathExists(tasksPath)) {
          const tasksContent = await fs.readFile(tasksPath, 'utf8');
          const parsedTasks = parseTasksFile(tasksContent);
          for (const lineNo of parsedTasks.missingTierLines) {
            warnings.push({
              severity: 'warning',
              code: 'TASK_MISSING_TIER',
              file: path.join(relChange, 'tasks.md'),
              line: lineNo,
              message: 'Task item should specify a test tier ([L1], [L2], [L3], or N/A).'
            });
          }
        }

        // Parse delta specs and delta test plans
        const deltaSpecFiles = await glob('delta/*/spec.md', { cwd: changePath, onlyFiles: true });
        for (const relDelta of deltaSpecFiles) {
          const absDelta = path.join(changePath, relDelta);
          const relFromRoot = path.relative(rootDir, absDelta);
          const content = await fs.readFile(absDelta, 'utf8');
          for (const legacy of findLegacyRequirementHeadings(content)) {
            errors.push({
              severity: 'error',
              code: 'LEGACY_REQUIREMENT_HEADING',
              file: relFromRoot,
              line: legacy.line,
              message: `Found OpenSpec-style heading "${legacy.text}". Rewrite as "### <CODE>-A1: <Title>" (permanent Spec ID required for # Covers and archive merging).`
            });
          }
          const parsed = parseSpecEntries(content, relFromRoot);
          for (const item of parsed) {
            allSpecEntries.push(item);
            if (registeredCodes.size > 0 && !registeredCodes.has(item.code)) {
              errors.push({
                severity: 'error',
                code: 'UNREGISTERED_CAPABILITY_CODE',
                file: relFromRoot,
                line: item.line,
                message: `Delta Spec ID "${item.id}" uses unregistered code "${item.code}". Register it in specs/README.md.`
              });
            }
          }
        }

        const deltaTestFiles = await glob('delta/*/test.md', { cwd: changePath, onlyFiles: true });
        for (const relDelta of deltaTestFiles) {
          const absDelta = path.join(changePath, relDelta);
          const relFromRoot = path.relative(rootDir, absDelta);
          const content = await fs.readFile(absDelta, 'utf8');
          allTestEntries.push(...parseTestPlanEntries(content, relFromRoot));
        }
      }
    }
  }

  // 4. Cross-check `# Covers: <ID>` annotations across test files
  const specById = new Map<string, SpecEntry>();
  for (const s of allSpecEntries) {
    // Latest entry (e.g., delta) overrides domain status
    specById.set(s.id, s);
  }

  const rawCoverRefs = hasSpecs ? await scanCoversInProject(rootDir) : [];
  const uniqueCoverFiles = [...new Set(rawCoverRefs.map((r) => r.file))];
  const gitIgnoredCoverFiles = await getGitIgnoredPaths(rootDir, uniqueCoverFiles);

  const ignoredRefsByFile = new Map<string, typeof rawCoverRefs>();
  const coverRefs: typeof rawCoverRefs = [];
  for (const ref of rawCoverRefs) {
    const normalizedFile = ref.file.replace(/\\/g, '/');
    if (gitIgnoredCoverFiles.has(normalizedFile)) {
      const list = ignoredRefsByFile.get(ref.file) ?? [];
      list.push(ref);
      ignoredRefsByFile.set(ref.file, list);
    } else {
      coverRefs.push(ref);
    }
  }

  for (const [file, refs] of ignoredRefsByFile) {
    const ids = [...new Set(refs.map((r) => r.id))];
    warnings.push({
      severity: 'warning',
      code: 'GITIGNORED_COVER_FILE',
      file,
      line: refs[0]?.line,
      message: `File "${file}" contains # Covers: annotations (${ids.join(', ')}) but is ignored by .gitignore; excluded from coverage so local lint matches CI.`
    });
  }

  const coveredIds = new Set<string>();
  const coveredParentIds = new Set<string>();

  for (const ref of coverRefs) {
    coveredIds.add(ref.id);
    const parentId = getParentSpecId(ref.id);
    if (parentId) coveredParentIds.add(parentId);
    const spec = resolveSpecEntry(ref.id, specById);
    if (!spec) {
      errors.push({
        severity: 'error',
        code: 'ORPHAN_COVER_ID',
        file: ref.file,
        line: ref.line,
        message: `Test references unknown Spec ID "${ref.id}" in Covers annotation.`
      });
    } else if (spec.removed) {
      warnings.push({
        severity: 'warning',
        code: 'REMOVED_COVER_ID',
        file: ref.file,
        line: ref.line,
        message: `Test references Spec ID "${ref.id}" which is marked REMOVED in ${spec.file}.`
      });
    }
  }

  const isTestItemCovered = (id: string): boolean => {
    const isSubItem = getParentSpecId(id) !== undefined;
    return isSubItem ? coveredIds.has(id) : coveredIds.has(id) || coveredParentIds.has(id);
  };

  // Check all non-removed test plan items (L1/L2/L3) against declared specs and L1/L2 coverage
  const activeL1Ids = new Set<string>();
  const activeL2Ids = new Set<string>();
  for (const t of allTestEntries) {
    if (t.removed) continue;
    const resolvedSpec = resolveSpecEntry(t.id, specById);
    if (!resolvedSpec) {
      errors.push({
        severity: 'error',
        code: 'TEST_PLAN_UNKNOWN_SPEC_ID',
        file: t.file,
        line: t.line,
        message: `test.md references Spec ID "${t.id}" not declared in any spec.md.`
      });
    }
    if (t.tier === 'L1') {
      activeL1Ids.add(t.id);
      if (!isTestItemCovered(t.id)) {
        warnings.push({
          severity: 'warning',
          code: 'UNCOVERED_L1_SPEC',
          file: t.file,
          line: t.line,
          message: `L1 requirement "${t.id}" has no test file with "# Covers: ${t.id}".`
        });
      }
    } else if (t.tier === 'L2') {
      activeL2Ids.add(t.id);
    }
  }

  // 5. Validate SKILL.md files in .agents/skills/ or skills/ (skipping gitignored entries)
  const rawSkillFiles = await glob(['skills/*/SKILL.md', '.agents/skills/*/SKILL.md'], {
    cwd: rootDir,
    ignore: ['references/**', 'node_modules/**', 'dist/**', 'dist-evals/**'],
    onlyFiles: true
  });
  const uniqueSkillFiles = [...new Set(rawSkillFiles)].sort();
  const gitIgnoredSkillFiles = await getGitIgnoredPaths(rootDir, uniqueSkillFiles);
  const skillFiles = uniqueSkillFiles.filter(
    (rel) => !gitIgnoredSkillFiles.has(rel.replace(/\\/g, '/'))
  );

  for (const relSkill of skillFiles) {
    const absSkill = path.join(rootDir, relSkill);
    const content = await fs.readFile(absSkill, 'utf8');
    const parsed = parseSkillFrontmatter(content);
    if (!parsed.valid) {
      errors.push({
        severity: 'error',
        code: 'INVALID_SKILL_FRONTMATTER',
        file: relSkill,
        message: parsed.error ?? 'Invalid SKILL.md frontmatter'
      });
    }
  }

  const coveredL1Count = [...activeL1Ids].filter(isTestItemCovered).length;
  const coveredL2Count = [...activeL2Ids].filter(isTestItemCovered).length;
  const removedCount = [...specById.values()].filter((s) => s.removed).length;
  const ok = errors.length === 0 && (!options.strict || warnings.length === 0);

  await recordTelemetry(rootDir, {
    stage: 'lint',
    changeId: options.changeId,
    durationMs: Date.now() - start,
    exitCode: ok ? 0 : 1,
    metadata: { errors: errors.length, warnings: warnings.length }
  });

  return {
    ok,
    errors,
    warnings,
    stats: {
      domains: domainCount,
      activeChanges: activeChangeCount,
      specIds: specById.size,
      removedSpecIds: removedCount,
      l1TestItems: activeL1Ids.size,
      coveredL1Items: coveredL1Count,
      l2TestItems: activeL2Ids.size,
      coveredL2Items: coveredL2Count,
      coverAnnotations: coverRefs.length,
      skillsChecked: skillFiles.length
    }
  };
}
