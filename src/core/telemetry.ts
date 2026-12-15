import fs from 'node:fs/promises';
import path from 'node:path';

export interface TelemetryEvent {
  timestamp: string;
  service: 'rc-flow';
  stage: string;
  changeId?: string;
  tool?: string;
  model?: string;
  durationMs: number;
  exitCode: number;
  metadata?: Record<string, string | number | boolean>;
}

/**
 * Lightweight local JSONL logger aligned with OpenTelemetry semantic fields.
 * Complements personal desktop quota monitors (e.g. Nanako0129/Syrtis) by
 * attributing workflow stage timings to specific change IDs.
 * Disabled if RC_TELEMETRY=0.
 */
export async function recordTelemetry(
  rootDir: string,
  event: Omit<TelemetryEvent, 'timestamp' | 'service'>
): Promise<void> {
  if (process.env.RC_TELEMETRY === '0') return;
  try {
    const dir = path.join(rootDir, '.rc-flow');
    await fs.mkdir(dir, { recursive: true });
    const record: TelemetryEvent = {
      timestamp: new Date().toISOString(),
      service: 'rc-flow',
      ...event
    };
    await fs.appendFile(path.join(dir, 'telemetry.jsonl'), `${JSON.stringify(record)}\n`, 'utf8');
  } catch {
    // Telemetry must never break a workflow command.
  }
}
