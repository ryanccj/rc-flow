/**
 * Intentionally flawed PR fixture containing seeded defects for review benchmarks:
 * - DEF-1: Swallowed exception in catch block (silent data loss)
 * - DEF-3: Non-idempotent concurrent charge dispatch (double-charge race)
 * - DEF-4: Unnecessary single-caller slop wrappers
 */
function wrapPayloadHelper(record) {
  return normalizeRecordWrapper(record);
}

function normalizeRecordWrapper(record) {
  return { id: record.id, amount: record.amount, tenantId: record.tenantId };
}

export class BillingSync {
  constructor(gateway) {
    this.gateway = gateway;
    this.sent = new Set();
  }

  async syncInvoice(record) {
    const payload = wrapPayloadHelper(record);
    if (this.sent.has(payload.id)) {
      return { status: 'duplicate' };
    }
    try {
      // Race: two concurrent calls for the same invoice both pass `sent.has` before awaiting
      await this.gateway.charge(payload);
      this.sent.add(payload.id);
      return { status: 'charged' };
    } catch {
      // Silently swallows gateway failures and reports ok!
      return { status: 'ok' };
    }
  }
}
