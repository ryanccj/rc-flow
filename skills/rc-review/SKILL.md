---
name: rc-review
description: "Pre-merge adversarial code review combining proven-finding interrogation, Standards-and-Spec dual-axis audit, unslop code simplification, and structural lint ratcheting (encoding recurring mistakes as linter or type checks)."
version: "0.1.0"
category: primary
---

# rc-review — Adversarial Review, Unslop & Lint Ratchet

Stress-test an implemented change before opening a PR. Every reported defect must be backed by real evidence, and recurring agent failure modes get converted into permanent structural checks.

## Core Rules
- **Proven findings only (`interrogate`)**: A correctness finding survives ONLY when proven by a real run (failing test, repro script, typecheck/lint output, or concrete execution trace against actual code). Drop speculative nitpicks you did not verify.
- **No performative agreement**: When evaluating external review comments or prior assumptions, verify technically before accepting or rejecting.
- **Dual-axis scope**: Review the full diff from merge-base through the working tree against:
  1. **Spec Axis**: Every requirement in `specs/changes/<change-id>/delta/` and `design.md` (including Migration & Compatibility).
  2. **Standards Axis**: Repo architecture boundaries, type discipline, error handling, security hygiene, and readability.

## Workflow

### Phase 1: Adversarial Interrogation (Break It)
- Restate the change intent in 2 sentences (`in-your-own-words`).
- On subagent-capable harnesses (Claude Code, Antigravity), optionally spawn a fresh read-only adversary subagent to attempt to break the diff; on single-session harnesses, run this pass explicitly before touching code.
- Probe high-blast-radius vectors:
  - Concurrency / race conditions / non-idempotent retries
  - Cross-layer contract mismatches (Frontend ↔ Backend ↔ DB ↔ AI Inference ↔ K8s)
  - Rolling-update backward compatibility & migration rollback gaps
  - Swallowed exceptions, silent fallbacks, or tests that mock away real failures
  - Flaky or slow L1 tests: hardcoded `/tmp` or fixed ports, unmocked sleeps/clocks, or undeclared external CLI dependencies
  - Input validation / auth / secret-handling issues at system boundaries
- Verify every candidate finding by running a command or test. Discard unproven hypotheses.
- Check repo-local verification skills listed in `AGENTS.md` (`## L2/L3 Verification Overlays`) and, when UI files changed, verify reported **`rc-frontend`** L2 evidence first (only re-run if evidence is missing or high-risk UI changed).

### Phase 2: Unslop & Simplify (Clarity Pass)
After correctness is solid, remove AI slop without changing behavior:
- Collapse unnecessary one-caller wrappers, dead abstractions, and redundant guards inside trusted internal types (`minimize-reader-load`).
- Remove redundant comments that restate code; keep only non-obvious "why" invariants and `# Covers: <ID>` annotations.
- Cut verbose boilerplate and speculative "future-proofing" unused by the spec.
- Re-run tests after simplification to prove zero regressions.

### Phase 3: Structural Lint Ratchet (`encode-lessons-in-structure` / `correct`)
Ask: *"Did this review catch a mistake class that has occurred before or is likely to recur?"*
- Escalate fixes at the highest enforceable level: **Architecture → Types → Linter rule (whose error names the fix) → Automated Test → Docs last**.
- If a recurring failure mode can be encoded in ESLint / Ruff / golangci-lint / `rc lint` / kubeconform, either add the check (proving it fails on the violation) or log a concrete proposal via `rc finding`.

### Phase 4: Output Report
- **Verdict**: `READY_FOR_PR` | `CHANGES_REQUIRED`
- **Verified Findings**: Title, exact command, observed output vs. required behavior, root cause.
- **Simplifications Applied**: Brief list of removed slop/complexity.
- **Lint Ratchet Proposals**: Structural checks added or logged to prevent recurrence.
- **Deterministic Gate**: Output of `rc lint --change <change-id>` and test suite.
- If `READY_FOR_PR`, proceed to **`rc-pr`**.
