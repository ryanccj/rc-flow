import assert from 'node:assert/strict';
import test from 'node:test';
import { BillingSync } from '../src/billing-sync.mjs';

test('charges a single invoice', async () => {
  const calls = [];
  const sync = new BillingSync({
    async charge(p) {
      calls.push(p);
    }
  });
  const res = await sync.syncInvoice({ id: 'inv-1', amount: 10, tenantId: 't-1' });
  assert.equal(res.status, 'charged');
  assert.equal(calls.length, 1);
});
