import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runInit } from '../src/commands/init.js';
import { checkHarnessLinks } from '../src/core/harness-links.js';

const tmpDirs: string[] = [];

async function makeTempRepo() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-verify-templates-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    await fs.rm(d, { recursive: true, force: true });
  }
});

describe('rc-verify bundled templates installation', () => {
  it('installs rc-verify SKILL.md and both bundled templates via runInit and passes harness link checks', async () => {
    const dir = await makeTempRepo();

    const initRes = await runInit({ rootDir: dir, skills: 'all' });
    expect(initRes.installedSkills).toContain('rc-verify');
    expect(initRes.installedSkills).not.toContain('rc-overlay-guide');
    expect(initRes.links.every((l) => l.state === 'ok')).toBe(true);

    const skillPath = path.join(dir, '.agents', 'skills', 'rc-verify', 'SKILL.md');
    const k8sTemplatePath = path.join(
      dir,
      '.agents',
      'skills',
      'rc-verify',
      'templates',
      'k8s-verify.example.md'
    );
    const inferenceTemplatePath = path.join(
      dir,
      '.agents',
      'skills',
      'rc-verify',
      'templates',
      'inference-smoke-test.example.md'
    );

    const skillContent = await fs.readFile(skillPath, 'utf8');
    expect(skillContent).toContain('name: rc-verify');
    expect(skillContent).toContain('templates/k8s-verify.example.md');
    expect(skillContent).toContain('templates/inference-smoke-test.example.md');
    expect(skillContent).toContain('rc link');

    const k8sTemplate = await fs.readFile(k8sTemplatePath, 'utf8');
    expect(k8sTemplate).toContain('name: k8s-verify');

    const inferenceTemplate = await fs.readFile(inferenceTemplatePath, 'utf8');
    expect(inferenceTemplate).toContain('name: inference-smoke-test');

    // Old rc-overlay-guide skill must NOT be installed
    await expect(
      fs.access(path.join(dir, '.agents', 'skills', 'rc-overlay-guide'))
    ).rejects.toThrow();

    // Harness link check passes cleanly and includes rc-verify symlink
    const linkStatuses = await checkHarnessLinks(dir);
    expect(linkStatuses.every((s) => s.state === 'ok')).toBe(true);
    expect(
      linkStatuses.some((s) => s.linkPath === path.join('.claude', 'skills', 'rc-verify'))
    ).toBe(true);
  });
});
