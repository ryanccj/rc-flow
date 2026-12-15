---
name: rc-principles
description: "Core engineering invariants governing rc-flow work: encode lessons in structure, prove it works with real output, fix root causes, sequence verifiable units, enforce boundary and type discipline, and guard the context window."
version: "0.1.0"
category: supporting
---

# rc-principles — Distilled Engineering Invariants

Apply these non-negotiable engineering principles across all `rc-flow` stages. Keep rules terse; whenever a rule can be enforced mechanically, convert it into code, types, or lints and delete redundant prose.

## The 10 Invariants

1. **Encode Lessons in Structure**: When you correct the same mistake twice, do not add more prompt text. Escalate in order: **Architecture → Types → Lint (whose error names the fix) → Automated Test → Docs last**.
2. **Prove It Works**: Never declare done from memory, mocks of the unit under test, or "it compiles". Run the real check and inspect actual output.
3. **Fix Root Causes**: Trace every failure to the first point the system went wrong. A defensive guard is valid only when the handled state is legitimate.
4. **Sequence Verifiable Units**: Break work into small vertical slices that each end in a green verifiable state. Do not advance while a prior unit is red.
5. **Test Behavior, Not Implementation**: Assert caller-observable outcomes so tests catch real regressions and survive internal refactoring.
6. **Boundary & Type Discipline**: Parse and validate external inputs strictly at system boundaries (CLI, HTTP, DB, AI inference payloads, K8s configs). Make illegal internal states unrepresentable; trust internal types and keep core logic pure.
7. **Subtract Before You Add**: Delete dead code, unused shims, and stale stubs before layering new logic on top.
8. **Minimize Reader Load**: Collapse single-caller wrappers, shrink mutable scope, and avoid shared mutable state unless serialization is a true domain invariant.
9. **Explain the Number**: Before trusting or reporting any latency, throughput, accuracy, or eval score, verify what limits it and prove the benchmark actually did the intended work.
10. **Guard the Context Window**: Route bulk reads and adversarial checks to fresh subagents or CLI scripts; keep the primary thread concise and focused on decisions.
