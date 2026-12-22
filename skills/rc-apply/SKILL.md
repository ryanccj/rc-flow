---
name: rc-apply
description: "Execute an approved specs/changes/ plan in a fresh context using per-task L1 TDD, verifiable vertical slices, # Covers: Spec ID annotations, side-discovery logging to specs/findings/, and L2/L3 verification before completion."
version: "0.1.0"
category: primary
---

# rc-apply — Fresh-Context Incremental Implementation & TDD

Implement `specs/changes/<change-id>/tasks.md` one verifiable unit at a time without cutting corners or expanding scope.

## Fresh Context & Role Separation
- **Prefer fresh context**: Start from `/new` before invoking **`/rc-apply <change-id>`** so planning chatter does not bloat context or bias testing.
- **Role isolation**:
  - On harnesses with native subagents (Claude Code, Antigravity), separate **Implementer** and **Test/Verification** passes when tasks are substantial so the same turn does not weaken tests to pass broken code.
  - On single-session harnesses (Copilot CLI, Codex), enforce the same boundary sequentially: write & run failing tests first, then write production code without altering test assertions unless the spec itself changed.

## Mode Adaptation
- **Bugfix (`bug-*`)**: Task 1 MUST write a failing test reproducing the exact bug and observe it **FAIL** for the expected reason before editing production code.
- **Feature / Refactor / Perf (`feat-*`, `refactor-*`, `perf-*`)**: Follow `tasks.md` slice by slice using SDD-guided L1 TDD.

## Execution Loop (Per Task in `tasks.md`)
Apply **sequence-verifiable-units** and **test-behavior-not-implementation**:
1. **Subtract before adding**: Remove dead code or obsolete stubs in scope first.
2. **RED (L1 Test First)**: Write a focused L1 test asserting user/caller-observable behavior (never test private internals or mock away the unit under test). Add `# Covers: <SPEC-ID>` (or `// Covers: <SPEC-ID>`) matching the exact ID or sub-test-item (`SYS-A1a`) from `test.md`. Run the test and confirm it fails for the right reason.
3. **GREEN (Minimal Implementation)**: Write the smallest clean code matching `design.md` contracts until the L1 test and existing suite pass.
4. **REFACTOR**: Clean up clarity without changing behavior; re-run tests to confirm green.
5. **CHECK OFF**: Mark the task `[x]` in `tasks.md` ONLY after observing real green command output. Do NOT start the next task while any prior unit is red.

## Handling Side Discoveries (Anti-Scope-Creep)
- If you uncover an unrelated bug, tech debt, or missing lint rule while working, **do NOT silently bundle it into this change**.
- Run `rc finding "<short title>" --change <change-id>` to log it in `specs/findings/` with evidence, then stay focused on `tasks.md`.

## End-of-Apply Verification Gate
Before claiming `rc-apply` is complete (`verification-before-completion` & `prove-it-works`):
1. Run full **L1** test suite + build/typecheck and inspect real exit codes.
2. Run **L2** verification (E2E, API, Playwright, or repo-local verification skills listed in `AGENTS.md` under `## L2/L3 Verification Overlays`, such as `k8s-verify` / `inference-smoke-test`). When frontend/UI files changed, invoke **`rc-frontend`** (Lightweight Smoke for small UI tweaks; Full Audit for new pages, layout/routing changes, or major components). Report real command output—never claim L2 passed based on mocks.
3. List any **L3** items (hardware / manual checks) explicitly for operator sign-off.
4. Run `rc lint --change <change-id>` and resolve all errors and uncovered L1 warnings.
5. Hand off to **`rc-review`**.
