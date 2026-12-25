---
name: rc-pr
description: "Verify CI/CD readiness, migration and rollback notes, L1/L2/L3 test evidence, and generate a clean Conventional Commit message and PR or MR draft from specs/changes/."
version: "0.1.0"
category: primary
---

# rc-pr — CI/CD Readiness, Conventional Commit & PR/MR Draft

Package a reviewed change into a clean, reviewer-friendly commit and Pull/Merge Request with full spec traceability and zero unverified claims.

## Safety Invariants
- **Never force-push, rewrite shared history, or push/publish** without explicit operator approval.
- **Evidence only**: Only tick L1/L2/L3 checkboxes that were actually executed and observed passing. Leave unrun L2/L3 checks explicitly unchecked with instructions for CI or the operator.

## Workflow

1. **Run Deterministic Pre-Flight**
   - Execute `rc pr <change-id> --write` (which runs `rc lint --change <change-id>`, checks `tasks.md` completion, extracts Spec IDs, L1/L2/L3 test counts, and `design.md` Migration notes, and writes `specs/changes/<change-id>/pr-draft.md`).
   - If `rc lint` fails or `tasks.md` has unchecked L1 items, stop and resolve them before opening a PR.

2. **Verify Working Tree & CI Readiness**
   - Inspect `git status` and `git diff --stat` to confirm no stray debug files, untracked scratch logs, or unintended edits outside scope.
   - Run the project's CI-equivalent local checks (build, typecheck, linter, L1 tests).
   - Confirm `Migration & Compatibility` notes cover rollout order, DB migration safety, and rollback steps.
   - If public architecture, workflows, or external interfaces changed, check whether human-facing `docs/` need an update (or log `rc finding` to sync later).

3. **Draft Clean Atomic Commit(s) & PR Body**
   - If the repository defines a PR/MR template (`.github/PULL_REQUEST_TEMPLATE*` or `.gitlab/merge_request_templates/`), align the draft with its required sections.
   - Polish `pr-draft.md` into a concise, high-signal PR description:
     - **Why / Intent**: 2–3 sentences linked to the Issue (and `specs/research/` report if applicable).
     - **What Changed**: Grouped by layer/contract, citing Spec IDs (`SYS-A1`, etc.).
     - **Verification Evidence**: Exact commands run + L1/L2/L3 status.
     - **Migration & Rollback**: Exact operator steps (or explicit `None`).
     - **Follow-up Findings**: Links to any `specs/findings/F-xxx.md` logged during work.
   - Present the suggested Conventional Commit message (`feat|fix|refactor|perf|chore(<scope>): <summary> (#<issue>)` with `Change-Id:` and `Specs:` trailers).

4. **Confirm & Handoff**
   - Ask the operator before running `git commit`, `git push`, or `gh pr create` / `glab mr create`.
   - Once merged, run **`rc-archive`** to fold deltas into `specs/domains/`.
