// Covers: QUO-A1
import assert from 'node:assert/strict';
import test from 'node:test';
import { QuotaManager } from '../src/quota.mjs';

test('sequential deductions reduce remaining balance accurately', async () => {
  const mgr = new QuotaManager({ 'tenant-1': 100 });
  const r1 = await mgr.deduct('tenant-1', 40);
  const r2 = await mgr.deduct('tenant-1', 70);
  assert.equal(r1.ok, true);
  assert.equal(r1.remaining, 60);
  assert.equal(r2.ok, false);
  assert.equal(r2.remaining, 60);
});
