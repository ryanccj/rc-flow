import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildProgram, runCli } from '../src/cli/index.js';
import { runEval } from '../src/commands/eval.js';
import { runInit } from '../src/commands/init.js';
import { runLink } from '../src/commands/link.js';
import { runLint } from '../src/commands/lint.js';
import { runUpdate } from '../src/commands/update.js';
import {
  MANIFEST_RELATIVE_PATH,
  hashBufferSha256,
  readSkillManifest,
  writeSkillManifest
} from '../src/core/skill-manifest.js';
import { getPackageRoot, getPackageVersion } from '../src/core/templates.js';

const tmpDirs: string[] = [];

async function makeTempRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-update-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('rc update & manifest lifecycle', () => {
  it('reads CLI version dynamically from package.json', async () => {
    const pkgRoot = await getPackageRoot();
    const pkg = JSON.parse(await fs.readFile(path.join(pkgRoot, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(getPackageVersion()).toBe(pkg.version);
    expect(buildProgram().version()).toBe(pkg.version);
  });

  it('writes .agents/.rc-flow-manifest.json on rc init without interfering with lint, eval, or link', async () => {
    const dir = await makeTempRepo();
    await runInit({ rootDir: dir, skills: 'all' });

    const { manifest, error } = await readSkillManifest(dir);
    expect(error).toBeUndefined();
    expect(manifest).not.toBeNull();
    expect(manifest?.schemaVersion).toBe(1);
    expect(manifest?.rcFlowVersion).toBe(getPackageVersion());
    expect(manifest?.skillsBundle).toBe('all');
    expect(Object.keys(manifest?.skills ?? {}).length).toBe(14);
    expect(manifest?.skills['rc-eval']?.files['RULE.md']).toMatch(/^sha256:/);
    expect(
      Object.keys(manifest?.skills['rc-verify']?.files ?? {}).some((f) => f.startsWith('templates/'))
    ).toBe(true);

    // Manifest file must remain invisible to rc link, rc lint, and rc eval
    const linkRes = await runLink({ rootDir: dir, check: true });
    expect(linkRes.ok).toBe(true);
    expect(linkRes.statuses.some((s) => s.linkPath.includes('.rc-flow-manifest'))).toBe(false);

    const lintRes = await runLint({ rootDir: dir });
    expect(lintRes.ok).toBe(true);
    expect(lintRes.stats.skillsChecked).toBe(14);

    const evalRes = await runEval({ rootDir: dir });
    expect(evalRes.ok).toBe(true);
    expect(evalRes.tier1?.skillsChecked).toBe(14);
  });

  it('updates unmodified built-in skills (including multi-file & pruned tracked files) while protecting AGENTS.md, specs/README.md, custom skills, and modified built-in skills', async () => {
    const dir = await makeTempRepo();
    await runInit({ rootDir: dir, skills: 'all' });

    // Customize protected project files & custom repo-local skill & Claude local settings
    const agentsPath = path.join(dir, 'AGENTS.md');
    const specsReadmePath = path.join(dir, 'specs', 'README.md');
    await fs.writeFile(agentsPath, '# Custom Team AGENTS.md\n', 'utf8');
    await fs.writeFile(specsReadmePath, '# Custom Specs Registry\n', 'utf8');

    const customSkillFile = path.join(dir, '.agents', 'skills', 'k8s-verify', 'SKILL.md');
    await fs.mkdir(path.dirname(customSkillFile), { recursive: true });
    await fs.writeFile(
      customSkillFile,
      '---\nname: k8s-verify\ndescription: Custom cluster check.\n---\n# k8s-verify\n',
      'utf8'
    );

    const claudeLocalSettings = path.join(dir, '.claude', 'settings.local.json');
    await fs.writeFile(claudeLocalSettings, '{"permissions":{"allow":["Bash"]}}\n', 'utf8');

    // Simulate an older version of `rc-eval` (unmodified relative to its manifest baseline + a stale tracked file)
    const oldRuleContent = '# Older RULE.md from v0.0.9\n';
    const staleFileContent = 'obsolete helper\n';
    const evalDir = path.join(dir, '.agents', 'skills', 'rc-eval');
    await fs.writeFile(path.join(evalDir, 'RULE.md'), oldRuleContent, 'utf8');
    await fs.writeFile(path.join(evalDir, 'deprecated.txt'), staleFileContent, 'utf8');

    const { manifest } = await readSkillManifest(dir);
    expect(manifest).not.toBeNull();
    manifest!.rcFlowVersion = '0.0.9';
    manifest!.skills['rc-eval']!.files['RULE.md'] = hashBufferSha256(Buffer.from(oldRuleContent));
    manifest!.skills['rc-eval']!.files['deprecated.txt'] = hashBufferSha256(
      Buffer.from(staleFileContent)
    );
    await writeSkillManifest(dir, manifest!);

    // Simulate a user-customized `rc-plan` (differs from manifest baseline)
    const customPlanContent = '# User customized rc-plan\n';
    const planSkillPath = path.join(dir, '.agents', 'skills', 'rc-plan', 'SKILL.md');
    await fs.writeFile(planSkillPath, customPlanContent, 'utf8');

    // 1. Dry-run previews updates without mutating disk
    const dryRes = await runUpdate({ rootDir: dir, dryRun: true });
    expect(dryRes.ok).toBe(true);
    expect(dryRes.previousVersion).toBe('0.0.9');
    expect(dryRes.entries.find((e) => e.skill === 'rc-eval')?.status).toBe('updated');
    expect(dryRes.entries.find((e) => e.skill === 'rc-plan')?.status).toBe('skipped-modified');
    expect(await fs.readFile(path.join(evalDir, 'RULE.md'), 'utf8')).toBe(oldRuleContent);
    await expect(fs.access(path.join(evalDir, 'deprecated.txt'))).resolves.toBeUndefined();

    // 2. Real update applies unmodified rc-eval update, removes stale tracked file, skips modified rc-plan, and links custom k8s-verify
    const updateRes = await runUpdate({ rootDir: dir });
    expect(updateRes.ok).toBe(true);
    expect(updateRes.entries.find((e) => e.skill === 'rc-eval')?.status).toBe('updated');
    expect(updateRes.entries.find((e) => e.skill === 'rc-plan')?.status).toBe('skipped-modified');
    expect(updateRes.entries.find((e) => e.skill === 'rc-verify')?.status).toBe('unchanged');

    // Verify stale tracked file removed and RULE.md restored to current package content
    await expect(fs.access(path.join(evalDir, 'deprecated.txt'))).rejects.toThrow();
    const pkgRoot = await getPackageRoot();
    const pkgRule = await fs.readFile(path.join(pkgRoot, 'skills', 'rc-eval', 'RULE.md'), 'utf8');
    expect(await fs.readFile(path.join(evalDir, 'RULE.md'), 'utf8')).toBe(pkgRule);

    // Verify all protected files & customizations remain intact
    expect(await fs.readFile(planSkillPath, 'utf8')).toBe(customPlanContent);
    expect(await fs.readFile(agentsPath, 'utf8')).toBe('# Custom Team AGENTS.md\n');
    expect(await fs.readFile(specsReadmePath, 'utf8')).toBe('# Custom Specs Registry\n');
    expect(await fs.readFile(customSkillFile, 'utf8')).toContain('k8s-verify');
    expect(await fs.readFile(claudeLocalSettings, 'utf8')).toContain('permissions');

    // Custom repo-local skill also gets synced into .claude/skills/
    expect(
      (await fs.lstat(path.join(dir, '.claude', 'skills', 'k8s-verify'))).isSymbolicLink()
    ).toBe(true);

    // 3. Re-running with --force overwrites customized rc-plan while preserving extra user-added files
    const userExtraFile = path.join(dir, '.agents', 'skills', 'rc-plan', 'team-notes.md');
    await fs.writeFile(userExtraFile, '# Extra team notes\n', 'utf8');

    const forceRes = await runUpdate({ rootDir: dir, only: ['rc-plan'], force: true });
    expect(forceRes.ok).toBe(true);
    expect(forceRes.entries).toHaveLength(1);
    expect(forceRes.entries[0]?.status).toBe('updated');

    const pkgPlan = await fs.readFile(path.join(pkgRoot, 'skills', 'rc-plan', 'SKILL.md'), 'utf8');
    expect(await fs.readFile(planSkillPath, 'utf8')).toBe(pkgPlan);
    expect(await fs.readFile(userExtraFile, 'utf8')).toBe('# Extra team notes\n');
  });

  it('protects legacy pre-manifest modified skills by default and adopts identical skills cleanly', async () => {
    const dir = await makeTempRepo();
    await runInit({ rootDir: dir, skills: 'core' });

    // Remove manifest to simulate a workspace initialized before manifest support existed
    await fs.unlink(path.join(dir, MANIFEST_RELATIVE_PATH));

    const modifiedApply = path.join(dir, '.agents', 'skills', 'rc-apply', 'SKILL.md');
    await fs.writeFile(modifiedApply, '# Legacy customized rc-apply\n', 'utf8');

    const res = await runUpdate({ rootDir: dir });
    expect(res.ok).toBe(true);
    expect(res.manifestPresent).toBe(false);
    expect(res.entries.find((e) => e.skill === 'rc-apply')?.status).toBe('skipped-legacy');
    expect(res.entries.find((e) => e.skill === 'rc-plan')?.status).toBe('unchanged');
    expect(await fs.readFile(modifiedApply, 'utf8')).toBe('# Legacy customized rc-apply\n');

    // Identical skills were adopted into the new manifest; modified legacy skill remains protected
    const { manifest } = await readSkillManifest(dir);
    expect(manifest?.skills['rc-plan']).toBeDefined();
    expect(manifest?.skills['rc-apply']).toBeUndefined();

    // Passing --force updates the legacy modified skill and records it in the manifest
    const forced = await runUpdate({ rootDir: dir, force: true });
    expect(forced.entries.find((e) => e.skill === 'rc-apply')?.status).toBe('updated');
    const afterForce = await readSkillManifest(dir);
    expect(afterForce.manifest?.skills['rc-apply']).toBeDefined();
  });

  it('respects core-only installations by default and installs missing skills only when explicitly requested', async () => {
    const dir = await makeTempRepo();
    await runInit({ rootDir: dir, skills: 'core' });

    // Default rc update must NOT inject uninstalled supporting skills
    const defaultRes = await runUpdate({ rootDir: dir });
    expect(defaultRes.entries).toHaveLength(9);
    expect(defaultRes.availableNotInstalled).toContain('rc-eval');
    expect(defaultRes.availableNotInstalled).toContain('rc-docs');
    await expect(fs.access(path.join(dir, '.agents', 'skills', 'rc-eval'))).rejects.toThrow();

    // Opt-in --only rc-eval installs just rc-eval
    const onlyRes = await runUpdate({ rootDir: dir, only: ['rc-eval'] });
    expect(onlyRes.entries).toHaveLength(1);
    expect(onlyRes.entries[0]?.status).toBe('added');
    await expect(
      fs.access(path.join(dir, '.agents', 'skills', 'rc-eval', 'RULE.md'))
    ).resolves.toBeUndefined();

    // Opt-in --skills all adds remaining supporting skills
    const allRes = await runUpdate({ rootDir: dir, skills: 'all' });
    expect(allRes.availableNotInstalled).toEqual([]);
    expect(allRes.entries.filter((e) => e.status === 'added').length).toBe(4);
  });

  it('fails closed on reverse/cyclic skills directory topology even with --force and sets CLI exitCode 1', async () => {
    const dir = await makeTempRepo();
    await fs.mkdir(path.join(dir, '.claude', 'skills', 'user-skill'), { recursive: true });
    await fs.writeFile(
      path.join(dir, '.claude', 'skills', 'user-skill', 'SKILL.md'),
      '# User Skill\n',
      'utf8'
    );
    await fs.mkdir(path.join(dir, '.agents'), { recursive: true });
    await fs.symlink(
      path.join('..', '.claude', 'skills'),
      path.join(dir, '.agents', 'skills'),
      'dir'
    );

    const res = await runUpdate({ rootDir: dir, skills: 'all', force: true });
    expect(res.ok).toBe(false);
    expect(res.hasCycleConflict).toBe(true);
    expect(
      await fs.readFile(path.join(dir, '.claude', 'skills', 'user-skill', 'SKILL.md'), 'utf8')
    ).toBe('# User Skill\n');

    const prevExitCode = process.exitCode;
    const origLog = console.log;
    console.log = () => {};
    try {
      process.exitCode = undefined;
      await runCli(['node', 'rc', 'update', '-d', dir, '--skills', 'all', '--force']);
      expect(process.exitCode).toBe(1);
    } finally {
      console.log = origLog;
      process.exitCode = prevExitCode;
    }
  });
});
