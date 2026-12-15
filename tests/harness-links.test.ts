import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkHarnessLinks, syncHarnessLinks } from '../src/core/harness-links.js';

const tmpDirs: string[] = [];

async function makeTempWorkspace() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-links-'));
  tmpDirs.push(dir);
  await fs.writeFile(path.join(dir, 'AGENTS.md'), '# Agents\n', 'utf8');
  await fs.mkdir(path.join(dir, '.agents', 'skills'), { recursive: true });
  return dir;
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    await fs.rm(d, { recursive: true, force: true });
  }
});

describe('harness-links', () => {
  it('creates granular symlinks without touching existing .claude/settings.local.json', async () => {
    const dir = await makeTempWorkspace();
    await fs.mkdir(path.join(dir, '.claude'), { recursive: true });
    const settingsPath = path.join(dir, '.claude', 'settings.local.json');
    await fs.writeFile(settingsPath, '{"keep":true}', 'utf8');

    const synced = await syncHarnessLinks(dir);
    expect(synced.every((s) => s.state === 'ok')).toBe(true);

    // Ensure .claude/settings.local.json survived untouched
    expect(await fs.readFile(settingsPath, 'utf8')).toBe('{"keep":true}');

    // Idempotent check
    const checked = await checkHarnessLinks(dir);
    expect(checked.every((s) => s.state === 'ok')).toBe(true);
  });

  it('refuses to overwrite an existing regular CLAUDE.md without --force', async () => {
    const dir = await makeTempWorkspace();
    await fs.writeFile(path.join(dir, 'CLAUDE.md'), '# Custom Claude\n', 'utf8');

    const first = await syncHarnessLinks(dir, { force: false });
    const claudeStatus = first.find((s) => s.linkPath === 'CLAUDE.md');
    expect(claudeStatus?.state).toBe('conflict-file');

    const forced = await syncHarnessLinks(dir, { force: true });
    expect(forced.every((s) => s.state === 'ok')).toBe(true);
  });
});
