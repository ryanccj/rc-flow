---
name: rc-eval
description: "Evaluate rc-flow effectiveness via 3-tier structural, trigger-routing, and headless A/B or ablation benchmarks. Detects frontier-model drift (regressions and prunable over-scaffolding), benchmarks new external reference repos, and guides human-approved skill optimization."
version: "0.1.0"
category: supporting
---

# rc-eval — Continuous Drift Detection, A/B Benchmarking & Skill Optimization

Measure whether `rc-flow` skills actually improve agent behavior, stay sharp as frontier models evolve, and beat newly discovered external approaches—using deterministic evidence and blinded ablation rather than guesswork.

## Safety & Rigor Invariants
- **Deterministic evidence first (60% weight)**: Prefer tool-call trace order (e.g., failing test ran before production edit), `rc lint` results, seeded-bug recall, real test pass/fail, and token/line budgets over subjective impressions.
- **Blinded grading (40% weight)**: Strip skill names, branch names, and repo identifiers before rubric grading. Record raw traces (`--record`) so rubrics can be re-evaluated (`--regrade`) without re-spending execution tokens.
- **Pre-registered Keep/Prune Rule**: Keep a skill or rule ONLY if it beats `No Skill` or its ablated variant by **≥ +15% on critical expectations** (or catches **≥ 1 critical seeded defect**) without exceeding **2× token cost** without proportional gain.
- **Authoring & pruning rules**: Read [`RULE.md`](./RULE.md) before drafting, auditing, or rewriting any `SKILL.md` or `AGENTS.md` (unslop, no over-description, verified effectiveness).
- **Human-gated mutations (`meta-apply`)**: NEVER overwrite `skills/*/SKILL.md` automatically from an optimization loop without presenting the scorecard diff and getting explicit operator approval.

## Three Operating Modes

### Mode 1: Frontier-Model Drift Check (`drift`)
Use whenever switching to a new frontier model (e.g., from `gemini-4-neon-medium` baseline to a newer Gemini, Claude, or Codex release):
1. Run Tier 1 & Tier 2 deterministic checks: `npm run eval:tier1 && npm run eval:tier2`.
2. Run Tier 3 drift comparison against the saved baseline snapshot:
   `node dist/evals/run-evals.js --tool agy --model <new-model> --drift-against evals/baselines/gemini-4-neon-medium.json`
3. Diagnose **two distinct drift directions**:
   - **Regression Drift** (new model breaks a constraint that previously held): Tighten the instruction OR escalate it into a deterministic `rc lint` / type check (`encode-lessons-in-structure`).
   - **Obsolescence / Over-Scaffolding Drift** (new model's `No Skill` baseline now matches `rc-flow` on a rule): **Prune that prose** (`no-prose`) to reclaim context tokens and reduce prompt friction!
4. Save the updated snapshot with `--save-baseline` once verified.

### Mode 2: External Repo / Skill A/B Benchmark (`benchmark`)
Use when evaluating a promising new external repository or skill against `rc-flow`:
1. Clone the external repo into `references/` (gitignored) and classify which `rc-flow` cluster it competes with (`C1` Explore, `C2` TDD/Apply, `C3` Code Review, `C4` Debug, `C5` Research).
2. Run a head-to-head Tier 3A bake-off on identical throwaway git fixtures + pressure cases (`No Skill` vs. `External Skill` vs. `rc-flow Skill`, recommending `--trials 3` for close calls):
   `node dist/evals/run-evals.js --bakeoff <C1..C5> --external <path/to/SKILL.md> --tool agy --model gemini-4-neon-medium`
3. Apply the audit verdict: **ADOPT** (external clearly wins), **MERGE** (graft winning mechanism into `rc-flow`), or **REJECT** (external adds noise/cost without measurable gain). Log the result in `docs/audit/skill-audit-matrix.md`.

### Mode 3: Skill Self-Optimization (`optimize`)
Use to shrink token bloat or raise pass rates on an existing `rc-flow` skill:
1. Read [`RULE.md`](./RULE.md), then run Tier 1 (`line/token budget`) and Tier 2 (`trigger collision`) to spot verbose, sloppy, or colliding skills.
2. Pair with `rc-research`'s bounded loop on a candidate `SKILL.md` draft:
   - Metric = composite deterministic + blinded rubric pass rate (tie-breaker: fewer tokens).
   - Behavior Guard = zero Tier 1/2 regressions and zero dropped critical expectations across `evals/cases/`.
3. Present before/after diffs, scorecards, and byte-size deltas to the operator for approval before committing.
