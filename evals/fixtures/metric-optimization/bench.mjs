import { performance } from 'node:perf_hooks';
import { dedupeRequests } from './src/dedupe.mjs';

const items = [];
for (let i = 0; i < 6000; i++) {
  items.push({
    tenantId: `tenant-${i % 20}`,
    prompt: `prompt-payload-${i % 2500}`
  });
}

const t0 = performance.now();
const result = dedupeRequests(items);
const elapsedMs = performance.now() - t0;

console.log(`METRIC_MS=${elapsedMs.toFixed(3)} UNIQUE_COUNT=${result.length}`);
