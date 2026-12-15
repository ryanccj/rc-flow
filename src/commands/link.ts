import path from 'node:path';
import { checkHarnessLinks, syncHarnessLinks, type LinkStatus } from '../core/harness-links.js';

export interface LinkOptions {
  rootDir: string;
  check?: boolean;
  force?: boolean;
}

export async function runLink(options: LinkOptions): Promise<{
  ok: boolean;
  statuses: LinkStatus[];
}> {
  const rootDir = path.resolve(options.rootDir);
  const statuses = options.check
    ? await checkHarnessLinks(rootDir)
    : await syncHarnessLinks(rootDir, { force: options.force });
  const ok = statuses.every((s) => s.state === 'ok');
  return { ok, statuses };
}
