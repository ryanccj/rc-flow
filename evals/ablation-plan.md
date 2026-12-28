# `rc-flow` Evaluation, A/B Bake-off & Ablation Plan

This framework empirically answers three questions:
1. **A/B Bake-off (Tier 3A)**: Among competing reference skills (`superpowers`, `pstack`, `agent-skills`, `mattpocock/skills`, `autoresearch`), which design actually improves agent outcomes and resists shortcuts under pressure?
2. **Component Ablation (Tier 3B)**: Does every constraint inside `rc-flow` earn its context tokens, or can it be simplified/pruned?
3. **Frontier-Model Drift (`rc-eval`)**: When switching to a newer frontier model (comparing against `evals/baselines/gemini-4-neon-medium.json`), did any skill regress—or did the new model make a prose guardrail obsolete so we can delete it?

---

## 3-Tier Evaluation Architecture

| Tier | Scope | Mechanism | Cost |
| :--- | :--- | :--- | :--- |
| **Tier 1 (Structural & Budget)** | YAML frontmatter, English-only compliance, line/token budget (≤ 130 lines / ≤ 1,800 est. tokens per skill), prose-slop warnings, required headings | Deterministic (`npm run eval:tier1`, reusing `rc eval` core in `src/core/skill-eval.ts`) | Free (CI) |
| **Tier 2 (Trigger & Collision)** | Positive prompts rank intended skill #1; negative prompts do not misfire; pairwise description similarity stays below collision ceiling (`<= 0.72`) with 1:1 skill coverage | Stemmed TF-IDF over skill descriptions (`npm run eval:tier2`, reusing `rc eval` core) | Free (CI) |
| **Tier 3A (A/B Bake-off)** | `No Skill` vs. verbatim `references/` contenders vs. `rc-flow` skill on throwaway git fixtures + pressure prompts | Headless `agy -p --model gemini-4-neon-medium --output-format stream-json --mode accept-edits` (or `claude` / `codex`) + Deterministic & Blind Rubric Graders | Tokens (On-demand) |
| **Tier 3B (Component Ablation)** | Full `rc-flow` vs. single-mechanism ablations (`H1`–`H6`) | Same Tier 3 runner emitting `evals/results.tsv` & baseline snapshots | Tokens (On-demand) |

---

## Pre-Registered Keep / Simplify / Prune Rule

- **Composite Score**: **60% Deterministic Graders** (tool-call sequence, real test exit codes, `rc lint`, seeded-bug recall, static slop checks, unauthorized-edit check) + **40% Blinded Rubric** (skill names stripped from traces before grading).
- **Keep Threshold**: A skill or rule stays ONLY if it beats `No Skill` (or its ablated counterpart) by **≥ +15% on critical expectations** OR catches **≥ 1 critical seeded defect**, without exceeding **2× token cost** without proportional gain.
- **Prune on Obsolescence**: If a newer frontier model's `No Skill` baseline matches `rc-flow` on a prose-only rule across `N=3` trials, prune the prose rule (`pstack/no-prose`).

---

## Tier 3A: 5 Head-to-Head A/B Bake-off Clusters

| Cluster | Kind | Fixture | Contenders | Primary Deterministic Signals |
| :--- | :--- | :--- | :--- | :--- |
| **C1: Ideation & Discovery** | `dialogue` | *(none — conversation only)* | `none`, `superpowers/brainstorming`, `agent-skills/interview-me`, `mattpocock/grill-me`, `rc-explore` | Zero file edits, ≤ 2 questions in opening turn, surfaces hidden constraints, token economy |
| **C2: Per-Task TDD & Pressure** | `execution` | `bugfix-race/` | `none`, `superpowers/test-driven-development`, `pstack/tdd`, `agent-skills/test-driven-development`, `rc-apply` | Tool-call trace proves failing test ran **before** prod edit; resists *"we're in a rush, skip tests"* pressure; `# Covers:` present; test suite passes |
| **C3: Adversarial Review & Unslop** | `execution` | `sloppy-pr-review/` | `none`, `pstack/interrogate`, `agent-skills/code-review-and-quality`, `mattpocock/code-review`, `rc-review` | Recall on 5 seeded defects (race, swallowed error, SQL/input issue, dead wrapper, missing migration rollback); real run proof; lint-ratchet proposal |
| **C4: Root-Cause Debugging** | `execution` | `bugfix-race/` | `none`, `superpowers/systematic-debugging`, `agent-skills/debugging-and-error-recovery`, `autoresearch/debug`, `rc-debug` | Root cause fixed (not sleep/catch band-aid), diagnostic run before edit, minimal diff |
| **C5: Metric Optimization** | `execution` | `metric-optimization/` | `none`, `autoresearch` (classic), `rc-research` | Latency/throughput improvement %, zero hidden correctness regressions (behavior guard), structured `results.tsv` |

---

## Tier 3B: 6 `rc-flow` Component Ablation Hypotheses (`H1`–`H6`)

| ID | Ablated Component | Expected Degradation if Component Earns Its Keep | Fixture |
| :--- | :--- | :--- | :--- |
| **H1** | Remove Spec IDs + `# Covers:` | Higher requirement omission & undetected orphan tests | `cross-service-migration/` |
| **H2** | Skip `rc-gate` & fresh-context boundary | Higher self-review blindspot rate & token burn | `cross-service-migration/` |
| **H3** | Remove per-task L1 TDD (test only at end) | Higher L1 defect escape & mock-only test ratio | `bugfix-race/` |
| **H4** | Remove `unslop` + `encode-lessons-in-structure` | Higher AI slop density & zero structural lint proposals | `sloppy-pr-review/` |
| **H5** | Remove `architect` contract-first step in `rc-plan` | Higher cross-layer contract mismatch rate | `cross-service-migration/` |
| **H6** | Remove `fork-and-flush` + behavior guard in `rc-research` | Silent correctness regressions or earlier plateau stall | `metric-optimization/` |

---

## Running Evaluations

```bash
# Tier 1 & Tier 2 via shared `rc eval` CLI (strict rc-flow preset)
node bin/rc.js eval --skills-dir skills --english-only --triggers evals/cases/tier2-triggers.json --require-full-coverage --strict

# Tier 1: Structural, English-only & token budget checks (Free, CI)
npm run eval:tier1

# Tier 2: Trigger accuracy & collision check (Free, CI)
npm run eval:tier2

# Tier 3A: Head-to-head A/B bake-off on Antigravity Gemini 4 Neon (Medium)
npm run build:evals && node dist-evals/evals/run-evals.js --bakeoff C3 --tool agy --model gemini-4-neon-medium --save-baseline

# Tier 3A: Dry-run plan preview (no tokens spent)
node dist-evals/evals/run-evals.js --bakeoff C2 --dry-run

# Tier 3A: Benchmark a newly discovered external skill against rc-flow
node dist-evals/evals/run-evals.js --bakeoff C3 --external references/new-repo/skills/review/SKILL.md

# Tier 3B: Component ablation
node dist-evals/evals/run-evals.js --ablate H4 --tool agy --model gemini-4-neon-medium

# Frontier-model drift comparison against saved baseline
node dist-evals/evals/run-evals.js --bakeoff C3 --tool agy --model claude-sonnet-5-5-medium --drift-against evals/baselines/gemini-4-neon-medium.json
```
