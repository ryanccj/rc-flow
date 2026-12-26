---
name: rc-eval
description: "Evaluate, audit, and optimize agent skills via rc eval (Tier 1 structure, budget, prose-slop; Tier 2 description collisions and trigger routing) and blinded Tier 3 A/B, ablation, or frontier-model drift benchmarks."
version: "0.1.0"
category: supporting
---

# rc-eval — Skill Evaluation, Drift Detection & Optimization

Measure whether agent skills (repo-local skills, customized workflow skills, or full skill suites) improve behavior, stay sharp as frontier models evolve, and beat competing approaches using deterministic evidence and blinded ablation.

## Safety & Rigor Invariants
- **Deterministic evidence first (60% weight)**: Prefer `rc eval`, tool-call trace order (e.g., failing test ran before production edit), `rc lint` results, seeded-defect recall, real test pass/fail, and token/line budgets over subjective impressions.
- **Blinded grading (40% weight)**: Strip skill names, branch names, and repo identifiers before rubric grading. Record raw traces so rubrics can be re-evaluated without re-spending execution tokens.
- **Pre-registered Keep/Prune Rule**: Keep a skill or rule ONLY if it beats `No Skill` or its ablated variant by **>= +15% on critical expectations** (or catches **>= 1 critical seeded defect**) without exceeding **2x token cost** without proportional gain.
- **Authoring & pruning rules**: Read [`RULE.md`](./RULE.md) before drafting, auditing, or rewriting any `SKILL.md` or `AGENTS.md` (unslop, no over-description, verified effectiveness).
- **Human-gated mutations (`meta-apply`)**: NEVER overwrite any `SKILL.md` or `AGENTS.md` automatically from an optimization loop without presenting before/after diffs, scorecards, and getting explicit operator approval.

## Three Operating Modes

### Mode 1: Deterministic Audit & Skill Optimization (`audit` / `optimize`)
Use to audit new repo-local skills, shrink token bloat, resolve trigger collisions, or raise pass rates on existing skills:
1. Read [`RULE.md`](./RULE.md).
2. Run `rc eval` (scans `.agents/skills/*/SKILL.md` by default). Add flags as needed: `--triggers <file>` for trigger-routing accuracy, `--strict` to fail on slop/budget warnings, `--english-only` to enforce English-only skills, or `--skills-dir <path>` for custom roots.
3. Fix frontmatter, budget, slop, or collision findings—or pair with `rc-research`'s bounded loop on a candidate `SKILL.md` draft:
   - Metric = composite deterministic + blinded rubric pass rate (tie-breaker: fewer tokens).
   - Behavior Guard = zero `rc eval` Tier 1/2 regressions and zero dropped critical expectations.
4. Present before/after diffs, scorecards, and byte/token deltas to the operator for approval before applying.

### Mode 2: A/B Benchmark & Ablation (`benchmark`)
Use when comparing a candidate external skill or testing whether an existing rule earns its tokens:
1. Set up an identical throwaway git fixture and pressure prompt; compare `No Skill` vs. `Candidate Skill` vs. `Current Skill` (or a single-rule ablation), running `>= 3` trials for close calls.
2. Score runs using 60% deterministic trace/outcome checks + 40% blinded rubric.
3. Apply the verdict: **ADOPT** (candidate clearly wins), **MERGE** (graft winning mechanism), or **REJECT** (adds noise or cost without measurable gain).

### Mode 3: Frontier-Model Drift Check (`drift`)
Use whenever switching to a newer frontier model:
1. Run `rc eval` for Tier 1/2 checks, then re-run saved Tier 3 benchmark cases on the new model against the prior baseline snapshot.
2. Diagnose **two distinct drift directions**:
   - **Regression Drift** (new model breaks a constraint that held before): Tighten the instruction OR escalate it into a deterministic linter, type, or test check.
   - **Obsolescence / Over-Scaffolding Drift** (`No Skill` now matches the skill): **Prune that prose** to reclaim context tokens and reduce prompt friction.
3. Save the updated baseline snapshot once verified.
