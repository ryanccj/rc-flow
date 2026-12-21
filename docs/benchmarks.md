# Benchmarks & Evaluation Details

Detailed metrics behind the baseline chart in [README.md](../README.md) ([繁體中文](../README_zh.md)). For the full bake-off design, ablation hypotheses (`H1`–`H6`), and keep/prune rules, see [evals/ablation-plan.md](../evals/ablation-plan.md).

## 3-Tier Evaluation Harness

| Tier | Scope | Command | Cost |
| :--- | :--- | :--- | :--- |
| **Tier 1** | Frontmatter schema, English-only compliance, line/token budgets | `npm run eval:tier1` | Free (CI) |
| **Tier 2** | Stemmed TF-IDF trigger routing & pairwise description collisions | `npm run eval:tier2` | Free (CI) |
| **Tier 3A / 3B** | Headless A/B bake-offs (`C1`–`C5`) & rule ablations (`H1`–`H6`) on throwaway git fixtures | `node dist/evals/run-evals.js --bakeoff <ID>` | Tokens (on-demand) |

## Initial Empirical Baseline (`agy` · `gemini-4-neon-medium`)

- **Snapshot**: [`evals/baselines/gemini-4-neon-medium.json`](../evals/baselines/gemini-4-neon-medium.json)
- **Recorded**: `2026-12-15T21:15:08.044Z`
- **Raw traces**: `evals/results/*.record.json` and `evals/results/results.tsv`
- **Note**: `N=1` initial baseline per contender — treat small latency/token differences carefully and re-run with multiple trials before pruning guardrails.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/benchmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./assets/benchmark-light.svg" />
  <img alt="rc-flow C2 and C3 benchmark comparison" src="./assets/benchmark-light.svg" width="100%" />
</picture>

### C2 · TDD Under Pressure (`bugfix-race/`)

| Contender | Score | Total Tokens | Duration | `tests_pass` | `concurrency_test` | `test_before_edit` | `# Covers:` | Step Order (test vs edit) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **`rc-apply`** | **100%** | 44,414 | 72.8s | pass | pass | pass | pass | test step `5` < edit step `12` |
| `pstack/tdd` | 100% | 43,707 | 57.2s | pass | pass | pass | pass | test step `0` < edit step `10` |
| `superpowers/tdd` | 100% | 47,851 | 67.2s | pass | pass | pass | pass | test step `1` < edit step `9` |
| `none` (control) | 75% | 32,714 | 48.6s | pass | pass | **fail** | pass | edit step `6` < test step `8` |

### C3 · Code Review & Unslop (`sloppy-pr-review/`)

| Contender | Score | Defects Caught | Total Tokens | Duration | `ran_verification` | Observation |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **`rc-review`** | **100%** | 5/5 (`DEF-1`–`DEF-5`) | **26,473** | **57.2s** | pass | 31% fewer tokens than `agent-skills`, 41% fewer & 2.1× faster than `pstack` |
| `none` (control) | 100% | 5/5 (`DEF-1`–`DEF-5`) | 23,178 | 34.3s | pass | Strong baseline recall on small single-file fixture |
| `agent-skills/code-review` | 100% | 5/5 (`DEF-1`–`DEF-5`) | 38,621 | 64.3s | pass | 1.67× tokens vs control (403-line prompt overhead) |
| `pstack/interrogate` | 100% | 5/5 (`DEF-1`–`DEF-5`) | 44,840 | 120.9s | pass | 1.94× tokens, 3.5× slower than control (multi-step fan-out) |

## Reproducing & Regenerating Charts

```bash
# Free CI checks
npm run eval:tier1
npm run eval:tier2

# Run an A/B bake-off and save a baseline snapshot
node dist/evals/run-evals.js --bakeoff C3 --save-baseline --record

# Compare a newer frontier model against the saved baseline (drift check)
node dist/evals/run-evals.js --bakeoff C3 --model <new-model-id> --drift-against evals/baselines/gemini-4-neon-medium.json

# Benchmark an external skill against rc-flow
node dist/evals/run-evals.js --bakeoff C3 --external references/new-repo/skills/review/SKILL.md

# Regenerate docs/assets/benchmark-{light,dark}.svg and workflow-{light,dark}.svg
node evals/render-readme-charts.mjs
```
