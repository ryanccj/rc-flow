import path from 'node:path';
import {
  checkGitignoreHygiene,
  checkHarnessLinks,
  syncHarnessLinks,
  type GitignoreWarning,
  type LinkStatus
} from '../core/harness-links.js';

export interface LinkOptions {
  rootDir: string;
  check?: boolean;
  force?: boolean;
}

export async function runLink(options: LinkOptions): Promise<{
  ok: boolean;
  statuses: LinkStatus[];
  gitignoreWarnings: GitignoreWarning[];
}> {
  const rootDir = path.resolve(options.rootDir);
  const statuses = options.check
    ? await checkHarnessLinks(rootDir)
    : await syncHarnessLinks(rootDir, { force: options.force });
  const gitignoreWarnings = await checkGitignoreHygiene(rootDir);
  const ok = statuses.every((s) => s.state === 'ok');
  return { ok, statuses, gitignoreWarnings };
}
