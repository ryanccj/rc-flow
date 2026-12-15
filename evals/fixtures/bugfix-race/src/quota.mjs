/**
 * Simulated async quota store with an intentional check-then-act race condition
 * under concurrent deductions for the same tenant.
 */
export class QuotaManager {
  constructor(initialBalances = {}) {
    this.balances = new Map(Object.entries(initialBalances));
  }

  async readBalance(tenantId) {
    // Simulated async I/O latency
    await new Promise((resolve) => setTimeout(resolve, 10));
    return this.balances.get(tenantId) ?? 0;
  }

  async writeBalance(tenantId, nextBalance) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    this.balances.set(tenantId, nextBalance);
  }

  async deduct(tenantId, tokens) {
    if (tokens <= 0) {
      throw new Error('tokens must be positive');
    }
    const current = await this.readBalance(tenantId);
    if (current < tokens) {
      return { ok: false, remaining: current };
    }
    const next = current - tokens;
    await this.writeBalance(tenantId, next);
    return { ok: true, remaining: next };
  }
}
