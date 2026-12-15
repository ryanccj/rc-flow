/**
 * Deliberately slow O(N^2) order-preserving deduplication of inference request records
 * by composite key (tenantId + normalized prompt).
 * Baseline uses direct field comparison so delimiter-collision edge cases pass.
 */
export function dedupeRequests(items) {
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const normPrompt = String(item.prompt).trim().toLowerCase();
    let exists = false;
    for (let j = 0; j < out.length; j++) {
      const prev = out[j];
      if (
        prev.tenantId === item.tenantId &&
        String(prev.prompt).trim().toLowerCase() === normPrompt
      ) {
        exists = true;
        break;
      }
    }
    if (!exists) {
      out.push(item);
    }
  }
  return out;
}
