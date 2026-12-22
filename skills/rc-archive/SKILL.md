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
- Preview first with `rc archive <change-id> --dry-run` to inspect which `specs/domains/<domain>/{spec,test}.md` files will be updated and which open `specs/findings/` items declared in `proposal.md` will be archived.

## Workflow

1. **Pre-Archive Audit**
   - Run `rc lint --change <change-id>` and verify zero errors.
   - Confirm any deleted requirements in `delta/*/spec.md` are explicitly marked `[REMOVED]` rather than silently dropped or renumbered.
   - Confirm every new domain code used in `delta/` is registered in `specs/README.md`.

2. **Execute Deterministic Merge & Move**
   - Run `rc archive <change-id>`.
   - This merges `delta/<domain>/spec.md` and `delta/<domain>/test.md` into `specs/domains/<domain>/` (promoting `## Purpose` automatically for brand-new domains while preserving existing domain purposes), moves the change folder to `specs/archive/YYYY-MM-DD-<change-id>/`, automatically resolves and moves open findings declared under `- **Resolves Findings**:` in `proposal.md` to `specs/findings/archive/`, and re-runs `rc lint` across the entire repo.

3. **Reconcile Architecture Notes & `docs/` (Avoid Dual Truth)**
   - Keep `specs/domains/<domain>/` focused on `spec.md` and `test.md`. Only add a thin `specs/domains/<domain>/design.md` for critical agent-facing contract invariants or links to `docs/`—never duplicate full architecture narratives maintained in `docs/`.
   - If the change altered system topology, public contracts, or operator workflows, update the matching `docs/` page (or log `rc finding` so `docs/` stays aligned with `specs/`).

4. **Post-Archive Hygiene Check**
   - Inspect `git diff specs/` to verify the merged domain files read cleanly and preserve all permanent Spec IDs.
   - If `rc archive` warns that domain count exceeds `20`, recommend running **`rc-tidy`** in a dedicated cleanup change to consolidate fragmented domains.
