import fs from 'node:fs/promises';
import path from 'node:path';
import {
  checkGitignoreHygiene,
  syncHarnessLinks,
  type GitignoreWarning
} from '../core/harness-links.js';
import { pathExists } from '../core/spec-parser.js';
import { recordTelemetry } from '../core/telemetry.js';
import { copyDirRecursive, getPackageRoot } from '../core/templates.js';

export interface InitOptions {
  rootDir: string;
  skills?: 'core' | 'all';
  force?: boolean;
}

export interface InitResult {
  createdDirs: string[];
  createdFiles: string[];
  installedSkills: string[];
  links: Awaited<ReturnType<typeof syncHarnessLinks>>;
  gitignoreWarnings: GitignoreWarning[];
}

const CORE_SKILLS = [
  'rc-explore',
  'rc-plan',
  'rc-gate',
  'rc-apply',
  'rc-review',
  'rc-pr',
  'rc-archive',
  'rc-debug',
  'rc-tidy'
];

// Meta-skills intended only for maintaining rc-flow itself, not target projects
const INTERNAL_ONLY_SKILLS = ['rc-eval'];

export async function runInit(options: InitOptions): Promise<InitResult> {
  const start = Date.now();
  const rootDir = path.resolve(options.rootDir);
  const pkgRoot = await getPackageRoot();

  const createdDirs: string[] = [];
  const createdFiles: string[] = [];
  const installedSkills: string[] = [];

  const requiredDirs = [
    'specs/domains',
    'specs/changes',
    'specs/research',
    'specs/findings',
    'specs/archive',
    '.agents/skills'
  ];

  for (const relDir of requiredDirs) {
    const abs = path.join(rootDir, relDir);
    if (!(await pathExists(abs))) {
      await fs.mkdir(abs, { recursive: true });
      createdDirs.push(relDir);
    }
  }

  // Copy specs/README.md template
  const specsReadmeDest = path.join(rootDir, 'specs', 'README.md');
  const specsReadmeSrc = path.join(pkgRoot, 'templates', 'specs', 'README.md');
  if ((options.force || !(await pathExists(specsReadmeDest))) && (await pathExists(specsReadmeSrc))) {
    await fs.copyFile(specsReadmeSrc, specsReadmeDest);
    createdFiles.push('specs/README.md');
  }

  // Copy AGENTS.md template
  const agentsDest = path.join(rootDir, 'AGENTS.md');
  const agentsSrc = path.join(pkgRoot, 'templates', 'AGENTS.md');
  if ((options.force || !(await pathExists(agentsDest))) && (await pathExists(agentsSrc))) {
    await fs.copyFile(agentsSrc, agentsDest);
    createdFiles.push('AGENTS.md');
  }

  // Install skills from package skills/ into .agents/skills/
  const srcSkillsDir = path.join(pkgRoot, 'skills');
  if (await pathExists(srcSkillsDir)) {
    const entries = await fs.readdir(srcSkillsDir, { withFileTypes: true });
    const mode = options.skills ?? 'all';
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (INTERNAL_ONLY_SKILLS.includes(entry.name)) continue;
      if (mode === 'core' && !CORE_SKILLS.includes(entry.name)) continue;
      const destSkillDir = path.join(rootDir, '.agents', 'skills', entry.name);
      await copyDirRecursive(path.join(srcSkillsDir, entry.name), destSkillDir, {
        overwrite: options.force
      });
      installedSkills.push(entry.name);
    }
  }

  // Sync cross-harness symlinks and check .gitignore hygiene
  const links = await syncHarnessLinks(rootDir, { force: options.force });
  const gitignoreWarnings = await checkGitignoreHygiene(rootDir);

  await recordTelemetry(rootDir, {
    stage: 'init',
    durationMs: Date.now() - start,
    exitCode: 0,
    metadata: { skillsInstalled: installedSkills.length }
  });

  return {
    createdDirs,
    createdFiles,
    installedSkills: installedSkills.sort(),
    links,
    gitignoreWarnings
  };
}
