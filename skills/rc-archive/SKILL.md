---
name: rc-archive
description: "Finalize a merged change by merging delta spec.md and test.md into specs/domains/, moving specs/changes/<change-id> into specs/archive/, verifying post-archive rc lint integrity, and checking for domain sprawl."
version: "0.1.0"
category: primary
---

# rc-archive — Delta Merge & Historical Archival

Promote completed change deltas into the permanent domain source of truth (`specs/domains/`) and archive the change record cleanly.

## Preconditions
- Confirm implementation, verification, and review are complete (all L1 tasks checked; L2/L3 verified or explicitly signed off).
- Preview first with `rc archive <change-id> --dry-run` to inspect which `specs/domains/<domain>/{spec,test}.md` files will be updated.

## Workflow

1. **Pre-Archive Audit**
   - Run `rc lint --change <change-id>` and verify zero errors.
   - Confirm any deleted requirements in `delta/*/spec.md` are explicitly marked `[REMOVED]` rather than silently dropped or renumbered.
   - Confirm every new domain code used in `delta/` is registered in `specs/README.md`.

2. **Execute Deterministic Merge & Move**
   - Run `rc archive <change-id>`.
   - This merges `delta/<domain>/spec.md` and `delta/<domain>/test.md` into `specs/domains/<domain>/`, moves the change folder to `specs/archive/YYYY-MM-DD-<change-id>/`, and re-runs `rc lint` across the entire repo.

3. **Reconcile Architecture Notes (if needed)**
   - If `design.md` introduced durable architectural contracts or ADRs, summarize them concisely into `specs/domains/<domain>/design.md` (keep it tight; full historical rationale stays in `specs/archive/`).

4. **Post-Archive Hygiene Check**
   - Inspect `git diff specs/` to verify the merged domain files read cleanly and preserve all permanent Spec IDs.
   - If `rc archive` warns that domain count exceeds `20`, recommend running **`rc-tidy`** in a dedicated cleanup change to consolidate fragmented domains.
