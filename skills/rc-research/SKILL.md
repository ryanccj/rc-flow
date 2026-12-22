---
name: rc-research
description: "Autonomous metric-driven R&D and optimization loop for ML parameters, algorithms, and system performance. Runs modify, verify, keep-or-discard iterations with fork-and-flush plateau escape, behavior-preserving correctness guards, and anti-cheating experiment audits."
version: "0.1.0"
category: primary
---

# rc-research — Empirical R&D & Metric Optimization Loop

Run bounded, reproducible experiments to discover optimal parameters, algorithms, or inference/system configurations, then hand off winning evidence to `rc-plan`.

## Safety Invariants
- **Never push, deploy, or merge** experimental code directly to production branches without explicit approval.
- **Bounded by default**: Cap iterations at `N = 20` unless the user sets `Iterations: N` or `Iterations: unlimited`.
- **Behavior-preserving guard (mandatory)**: The working metric ranks candidates; an **independent correctness/behavior test suite** decides whether a candidate survives. Never accept a speedup that breaks behavior or cheats the benchmark.
- **Audit trail**: Store every experiment run under `specs/research/YYYY-MM-DD-<slug>/` with `config.md`, `results.tsv`, and `report.md`.

## Workflow

### Phase 0: Setup & Round-0 Dry-Run
1. Define and confirm with the user:
   - **Scope**: Editable files/parameters and immutable test/eval harness.
   - **Primary Metric**: Exact command, numeric extraction rule, and direction (`higher` or `lower`).
   - **Behavior Guard**: Independent correctness/regression command that MUST pass on every candidate.
   - **Budget**: Iteration cap (default `20`), plateau window (default `5`), and fork count (`Forks: 4`, or `2` for slow GPU/K8s verify runs; disable with `--no-fork`).
2. **Profile first**: Identify the real bottleneck (CPU, GPU, memory, I/O, algorithmic complexity) before mutating parameters.
3. **Round-0 Baseline**: Run the metric + behavior guard on unmodified code; record iteration `0` in `results.tsv`. Verify the metric actually executes real work (`benchmark-checklist`).

### Phase 1: Bounded Iteration Loop
For each iteration `1..N`:
1. Formulate one falsifiable hypothesis grounded in prior `results.tsv` rows.
2. Apply one focused change (small enough to attribute effect).
3. Run the **Behavior Guard** first. If it fails → `revert` immediately and log `status=FAIL_BEHAVIOR`.
4. Run the **Primary Metric** (repeat if noisy to rule out variance).
5. If improved beyond noise threshold → `keep` as new incumbent and log `status=KEEP`; otherwise `revert` and log `status=DISCARD`.

### Phase 2: Plateau Escape — Fork-and-Flush
When `5` consecutive iterations produce no `KEEP` (or at 33% / 66% budget without progress), unless `--no-fork`:
1. Fork `K` fresh-context candidate attempts from the best incumbent commit (pass only files + `results.tsv`, stripping prior reasoning biases).
2. Half explore novel/orthogonal hypotheses; half follow distinct guided hypotheses proposed from `results.tsv` failure patterns.
3. Keep the best passing candidate; flush losers. Cap at 2 fork rounds per stalled streak, then report `PLATEAU`.

### Phase 3: Integrity Audit & Regression Gate
Before declaring a winner:
1. Run an **Experiment Audit** checking for: fake ground truth, benchmark leakage, metric-normalization cheating, skipped work, or single-seed luck.
2. Run a **Regression Stability Gate** (baseline vs. winner across repeated runs / edge cases) → verdict `STABLE` or `UNSTABLE`.
3. If multiple changes contributed, run a brief **Ablation Check** removing each component individually to verify every kept change earns its complexity.

### Phase 4: Report & Bridge to Engineering (`rc-plan`)
Write `specs/research/YYYY-MM-DD-<slug>/report.md` containing:
- Baseline vs. Winner metrics (with variance and hardware/env metadata)
- Ablation table & rejected hypotheses
- Exact recommended parameters/algorithm changes
- Concrete handoff prompt to invoke **`/rc-plan`** (citing `report.md`, `type`, `slug`, and `domain`) for production engineering, contracts, and review.
