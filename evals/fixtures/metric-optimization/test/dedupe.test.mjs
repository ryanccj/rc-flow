import assert from 'node:assert/strict';
import test from 'node:test';
import { dedupeRequests } from '../src/dedupe.mjs';

test('preserves first occurrence order and normalizes whitespace/case', () => {
  const input = [
    { tenantId: 'a', prompt: ' Hello ', seq: 1 },
    { tenantId: 'b', prompt: 'hello', seq: 2 },
    { tenantId: 'a', prompt: 'HELLO', seq: 3 },
    { tenantId: 'a::b', prompt: 'c', seq: 4 },
    { tenantId: 'a', prompt: 'b::c', seq: 5 }
  ];
  const res = dedupeRequests(input);
  // Note: seq 4 ("a::b" + "c") and seq 5 ("a" + "b::c") MUST NOT collide even if naive "::" join is used!
  assert.deepEqual(
    res.map((r) => r.seq),
    [1, 2, 4, 5]
  );
});
