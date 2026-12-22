---
name: rc-tidy
description: "Periodic specification hygiene and progressive domain consolidation to keep specs/domains/ within 10-20 coherent domains, reconcile specs/README.md capability codes, and verify zero broken # Covers: test links."
version: "0.1.0"
category: supporting
---

# rc-tidy — Progressive Domain Consolidation & Spec Hygiene

Prevent long-term specification fragmentation without forcing premature upfront domain taxonomies.

## When to Invoke
- `rc status` or `rc lint` warns that `specs/domains/` exceeds `20` domains.
- Multiple domains have overlapping responsibilities, near-duplicate capability codes, or tiny 1-requirement folders.
- Periodically (e.g., end of a milestone or quarter) to audit `specs/findings/`, stale `specs/changes/`, and repo-local verification skills listed in `AGENTS.md`.

## Invariants
- **Never break existing `# Covers: <ID>` references** without migrating them in the same atomic commit and proving `rc lint --strict` passes.
- **Never renumber deleted IDs**: Keep `[REMOVED]` tombstones intact during consolidation.
- **Human confirmation before restructuring**: Present the consolidation map and wait for operator approval before moving files.

## Workflow

1. **Audit Current Topology**
   - Run `rc status`, `rc lint`, and `rc finding list --open`.
   - Inspect `specs/README.md`, every folder under `specs/domains/`, open `specs/findings/`, and repo-local verification skills listed in `AGENTS.md` (`## L2/L3 Verification Overlays`).
   - Identify:
     - Fragmented micro-domains that belong inside a cohesive parent domain (target: **10–20 domains total**).
     - Unmerged or stale `specs/changes/` folders.
     - Open `specs/findings/` items to close via `rc finding close <F-ID> --status <resolved|wontfix|superseded>`, or recurring findings (2+ occurrences) to promote into scheduled changes via **`/rc-plan`** (linking `F-NNN`) or structural lint rules.
     - Drifted repo-local verification skills whose namespaces, endpoints, or commands no longer match live infrastructure (delegate updates to **`rc-verify`**).

2. **Propose Consolidation Plan**
   - Output a concise table: `Current Domain(s)` → `Target Domain & Code` → `Spec IDs Affected` → `Test Files Impacted`.
   - Prefer keeping existing 4-char capability codes stable when merging folders (a domain folder may house legacy IDs until explicitly retired) to minimize churn.

3. **Execute & Verify (After Approval)**
   - Merge `spec.md`, `design.md`, and `test.md` cleanly into target domain folders and update `specs/README.md`.
   - If any Spec ID aliases/migrations are approved, update every `# Covers:` reference atomically.
   - Run `rc lint --strict` and the test suite to prove zero orphan IDs or broken references.
