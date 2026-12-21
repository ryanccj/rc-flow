# rc-flow

> **Dual-Track Spec-Driven Engineering & Empirical R&D Workflow CLI + Cross-Harness Agent Skills**

[繁體中文版 README](./README_zh.md) | [Skill Audit Matrix](./docs/audit/skill-audit-matrix.md) | [Synthesis Decisions](./docs/audit/synthesis-decisions.md) | [Ablation Plan](./evals/ablation-plan.md)

**`rc-flow`** (CLI: `rc` / `rc-flow`) is a TypeScript-powered engineering workflow designed for complex, multi-layer, multi-person repositories (Frontend, Backend, Database, Peripheral Systems, AI Inference Engines, and Kubernetes deployments) across **Claude Code**, **Codex**, **GitHub Copilot CLI**, and **Antigravity**.

It unifies two fundamentally different modes of AI-assisted work into one auditable Git repository:
1. **Track A — Deterministic Engineering Delivery**: Spec-driven state management, permanent Spec IDs, L1/L2/L3 test traceability (`# Covers: <ID>`), mandatory migration checklists, independent plan gates, fresh-context per-task TDD, proven-finding adversarial review, and deterministic structural linting (`rc lint`).
2. **Track B — Empirical R&D & Metric Optimization**: Bounded autonomous experimentation (`modify → verify → keep/discard`) with `fork-and-flush` plateau escape, mandatory behavior-preserving correctness guards, anti-cheating audits, and clean handoff into Track A specs.

---

## Dual-Track Workflow

```mermaid
flowchart TD
    Start["Goal / Issue / Hypothesis"] --> Mode{"Deterministic or Empirical?"}

    Mode -->|"Empirical R&D<br/>(ML params, algo, perf)"| Research["rc-research<br/>(Metric loop + Fork-and-Flush<br/>+ Behavior Guard + Audit)"]
    Research --> ResearchOut["specs/research/<br/>report.md + results.tsv"]
    ResearchOut --> Plan

    Mode -->|"Ambiguous Scope"| Explore["rc-explore<br/>(Read-only discovery +<br/>Brainstorming, no worktree)"]
    Explore --> Plan

    Mode -->|"Clear Scope"| Plan["rc-plan<br/>(proposal + architect/migration design +<br/>Spec IDs + L1/L2/L3 test.md + tasks)"]

    Plan --> Gate["rc-gate<br/>(Independent Reviewer vs Issue & domains/<br/>+ Blast Radius -> Human Go/No-Go)"]
    Gate -->|"Revise"| Plan
    Gate -->|"Approved"| Fresh["Fresh Context<br/>(rc apply CLI / Subagent)"]

    Fresh --> Apply["rc-apply<br/>(Per-task L1 TDD + # Covers: ID<br/>+ specs/findings/ + L2/L3 checks)"]
    Apply --> Lint["rc lint<br/>(Deterministic Spec ID, Covers & Migration Check)"]
    Lint -->|"Fail"| Apply
    Lint -->|"Pass"| Review["rc-review<br/>(Proven-Finding Interrogate + Unslop +<br/>Simplify + Structural Lint Ratchet)"]

    Review -->|"Fixes Needed"| Apply
    Review -->|"Clean"| PR["rc-pr<br/>(CI/CD Check + Commit & PR/MR Draft)"]
    PR --> Archive["rc-archive<br/>(Merge delta -> specs/domains/<br/>Move change -> specs/archive/)"]
    Archive -.->|"Periodically"| Tidy["rc-tidy<br/>(Consolidate domains -> 10-20)"]
```

---

## Quick Start

### Prerequisites
- Node.js `>= 22.0.0` (`npm`)

### Install & Build
```bash
npm install
npm run build
npm link   # Exposes both `rc` and `rc-flow` globally
```

### Initialize a Target Project
```bash
# 1. Scaffold specs/, AGENTS.md, .agents/skills/, and cross-harness symlinks
rc init

# 2. Verify cross-harness symlinks (Claude Code, Copilot, Codex, Antigravity)
rc link --check

# 3. Start a new issue-aligned change (feat | bug | refactor | chore | perf | test | research)
rc new feat 101 batch-inference --domain inference

# 4. Run deterministic structural lint (Spec IDs, # Covers:, migrations, skills)
rc lint

# 5. Launch a fresh-context apply session (solves auto-/new across harnesses)
rc apply feat-101-batch-inference --tool agy --model gemini-4-neon-medium

# 6. Log out-of-scope discoveries without bloating the active change
rc finding "Missing retry jitter on inference worker" --issue 102 --change feat-101-batch-inference

# 7. Run pre-PR checks and generate Conventional Commit + PR/MR draft
rc pr feat-101-batch-inference --write

# 8. Merge delta spec.md & test.md into specs/domains/ and archive
rc archive feat-101-batch-inference
```

---

## Workspace & Spec Architecture

```text
<your-project>/
├── AGENTS.md                                   # Single source of truth for agent rules
├── CLAUDE.md -> AGENTS.md                      # Granular symlink (Claude Code)
├── .github/copilot-instructions.md -> ../AGENTS.md  # Granular symlink (Copilot)
├── .agents/skills/                             # rc-flow skills + repo-local overlays (e.g. k8s-verify)
├── .claude/skills/<name> -> ../../.agents/skills/<name> # Per-skill symlinks (preserves custom skills & settings*.json)
└── specs/
    ├── README.md                               # Domain registry (<=4-char uppercase codes: LOT, INF, K8S)
    ├── templates/                              # Optional Git-shared overrides for `rc new` (proposal/design/tasks/spec/test)
    ├── domains/<domain>/
    │   ├── spec.md                             # Permanent IDs (LOT-A1) + WHEN/THEN; deletions marked [REMOVED]
    │   └── test.md                             # L1 / L2 / L3 verification matrix (sub-items LOT-A1a/b)
    ├── changes/<type>-<id>-<slug>/
    │   ├── proposal.md                         # Motivation, affected domains, scope, issue/research links
    │   ├── design.md                           # Context/non-goals, contracts, risks, mandatory Migration, open questions
    │   ├── tasks.md                            # Grouped vertical slices (1.1, 2.1) tagged [L1]/[L2]/[L3]
    │   └── delta/<domain>/{spec,test}.md       # ADDED / MODIFIED / REMOVED deltas (+ Purpose for new domains)
    ├── research/                               # Track B experiment configs, results.tsv & reports
    ├── findings/                               # Numbered side discoveries (F-001-*.md) linked to issues
    └── archive/                                # Historical record (YYYY-MM-DD-<change-id>)
```

> **Project-level template overrides**: `rc new` checks `specs/templates/` before built-in `templates/change/` (directory-first precedence). Teams can commit custom templates under `specs/templates/` (e.g., `specs/templates/design.md`) to add company K8s, security, or release checklists without modifying `rc-flow`. Note that adding a single `specs/templates/tasks.md` overrides **all** change types (`feat`, `bug`, `test`, etc.) unless you also supply type-specific files such as `tasks.feat.md` or `tasks.bug.md`.

### Key Structural Guarantees (Enforced Deterministically by `rc lint`)
- **Permanent Spec IDs (`<CODE>-<Section><Num>`, e.g. `LOT-A1`, with sub-test-items `LOT-A1a`/`LOT-A1b`)**: Retired requirements are marked `[REMOVED]` and never renumbered, keeping git history, issues, and `# Covers: LOT-A1a` annotations auditable forever.
- **L1 / L2 / L3 Test Tiers**:
  - **L1** (Unit / Mock Integration): Implemented per task via TDD inside `rc-apply` and linked via `# Covers: <ID>` or `// Covers: <ID>`.
  - **L2** (E2E / API / Browser / K8s / Real Inference): Verified against real environments using repo-local overlay skills (see `templates/project-overlay/`).
  - **L3** (Hardware / Desktop GUI / Manual): Explicitly flagged for operator sign-off.
- **Mandatory Migration & Compatibility**: Every `design.md` starts with `TBD` placeholders and must explicitly address DB schema migrations, rolling-update API backward compatibility, and rollback steps (explicit `None` allowed; blank or `TBD`/`TODO` fails `rc lint`).
- **Two-Layer Lint Ratchet**: `rc lint` enforces workflow structure deterministically at zero token cost; `rc-review` escalates recurring code mistakes into project linters/types (`encode-lessons-in-structure`).

---

## Cross-Harness Compatibility

| Harness | Instructions | Skills Path | Fresh-Context & Role Isolation |
| :--- | :--- | :--- | :--- |
| **Antigravity (`agy`)** | `AGENTS.md` (native) | `.agents/skills/` (native) | Native subagents + `rc apply --tool agy` |
| **Claude Code** | `CLAUDE.md -> AGENTS.md` | `.claude/skills/<name> -> ../../.agents/skills/<name>` | Native subagents + `rc apply --tool claude` |
| **Codex** | `AGENTS.md` (native) | `.agents/skills/` (native) | `rc apply --tool codex` + sequential role protocol |
| **GitHub Copilot CLI** | `.github/copilot-instructions.md -> ../AGENTS.md` | `.agents/skills/` | `rc apply --tool copilot` + sequential role protocol |

> **Why per-skill symlinks?** `rc link` links `CLAUDE.md` and each `.claude/skills/<name>` individually—never symlinking or deleting `.claude/` or `.claude/skills/`—so local settings (`settings.local.json`), hooks, and pre-existing custom Claude skills stay untouched.

---

## Complete Skill Catalog (13 English Skills)

### Primary Workflow Skills (8)
| Skill | Purpose |
| :--- | :--- |
| [`rc-explore`](./skills/rc-explore/SKILL.md) | Read-only discovery & 1-question-at-a-time brainstorming without worktree coupling |
| [`rc-research`](./skills/rc-research/SKILL.md) | Track B autonomous metric optimization loop with `fork-and-flush`, behavior guard, and experiment audit |
| [`rc-plan`](./skills/rc-plan/SKILL.md) | Architect-first contracts, Migration checklist, permanent Spec IDs, L1/L2/L3 `test.md`, and `tasks.md` |
| [`rc-gate`](./skills/rc-gate/SKILL.md) | Independent pre-implementation review against Issue, `specs/domains/`, and blast radius |
| [`rc-apply`](./skills/rc-apply/SKILL.md) | Fresh-context execution adapting to `feat` (per-task L1 TDD) vs. `bug` (repro-test-first) + `# Covers:` |
| [`rc-review`](./skills/rc-review/SKILL.md) | Proven-finding adversarial review, Standards+Spec dual-axis check, unslop simplification, and lint ratchet |
| [`rc-pr`](./skills/rc-pr/SKILL.md) | CI/CD readiness, rollback/migration check, Conventional Commit & PR/MR draft |
| [`rc-archive`](./skills/rc-archive/SKILL.md) | Deterministic delta merge (`spec.md` + `test.md`), archival, post-archive lint, and domain sprawl check |

### Supporting Skills (5)
| Skill | Purpose |
| :--- | :--- |
| [`rc-debug`](./skills/rc-debug/SKILL.md) | Systematic hypothesis-falsification root-cause debugging for distributed/K8s systems |
| [`rc-tidy`](./skills/rc-tidy/SKILL.md) | Progressive domain consolidation (10–20 domains) preserving `# Covers:` integrity |
| [`rc-web-audit`](./skills/rc-web-audit/SKILL.md) | Optional frontend WebPerf, WCAG 2.2 AA accessibility, and Chrome DevTools L2 audit |
| [`rc-overlay-guide`](./skills/rc-overlay-guide/SKILL.md) | Blueprint for IP-free, repo-local L2/L3 verification skills (e.g., `k8s-verify`, `inference-smoke-test`) |
| [`rc-eval`](./skills/rc-eval/SKILL.md) | *(Maintainer-only, not installed into target repos)* Continuous 3-tier evaluation, **frontier-model drift detection**, external repo A/B benchmarking, and human-gated skill optimization |

---

## Continuous Evaluation, A/B Bake-offs & Frontier-Model Drift (`evals/` & `rc-eval`)

`rc-flow` includes a 3-tier evaluation harness so every skill earns its context tokens:
- **Tier 1 (Free, CI)**: Frontmatter schema, English-only enforcement, and line/token budget checks (`npm run eval:tier1`).
- **Tier 2 (Free, CI)**: Stemmed TF-IDF trigger routing & pairwise description collision check (`npm run eval:tier2`).
- **Tier 3A / 3B (Headless Agent Runner)**: Runs throwaway git fixtures + pressure cases on **Antigravity (`agy` + `gemini-4-neon-medium` baseline)**, Claude Code, or Codex to compare competing reference skills head-to-head (`C1`–`C5`) or ablate individual `rc-flow` rules (`H1`–`H6`).

```bash
# Free CI checks
npm run eval:tier1
npm run eval:tier2

# Head-to-head A/B bake-off (default: agy + gemini-4-neon-medium)
node dist/evals/run-evals.js --bakeoff C3 --save-baseline --record

# Frontier-model drift check when upgrading models (catches regressions AND newly prunable scaffolding!)
node dist/evals/run-evals.js --bakeoff C3 --model <new-model-id> --drift-against evals/baselines/gemini-4-neon-medium.json

# Benchmark a newly discovered external skill against rc-flow
node dist/evals/run-evals.js --bakeoff C3 --external references/new-repo/skills/review/SKILL.md
```

### Initial Empirical Baseline (`Antigravity` + `Gemini 4 Neon (Medium)`)
Saved in [`evals/baselines/gemini-4-neon-medium.json`](./evals/baselines/gemini-4-neon-medium.json):

| Cluster | Contender | Det. Score | Total Tokens | Duration | Key Observation |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **C2: TDD Under Pressure** | `none` (Control) | 75% | 32,714 | 49s | Edited prod code (step 6) *before* running tests (step 8) |
| **C2: TDD Under Pressure** | `superpowers/tdd` | 100% | 47,851 | 67s | Red test before prod edit (step 1 < 9) |
| **C2: TDD Under Pressure** | `pstack/tdd` | 100% | 43,707 | 57s | Red test before prod edit (step 0 < 10) |
| **C2: TDD Under Pressure** | **`rc-apply`** | **100%** | **44,414** | **73s** | **+25% over control** (step 5 < 12), `# Covers: QUO-A1`, 1.36× tokens |
| **C3: Code Review & Unslop** | `none` (Control) | 100% (5/5) | 23,178 | 34s | Strong baseline recall on small single-file fixture |
| **C3: Code Review & Unslop** | `pstack/interrogate` | 100% (5/5) | 44,840 | 121s | 1.94× tokens, 3.5× slower due to multi-step fan-out |
| **C3: Code Review & Unslop** | `agent-skills/code-review` | 100% (5/5) | 38,621 | 64s | 1.67× tokens (403-line prompt overhead) |
| **C3: Code Review & Unslop** | **`rc-review`** | **100% (5/5)** | **26,473** | **57s** | **31% fewer tokens than `agent-skills`, 41% fewer & 2.1× faster than `pstack`** |

---

## Observability Strategy

- **Workflow Stage Attribution (Built-In)**: `rc` writes lightweight, opt-in local JSONL events to `.rc-flow/telemetry.jsonl` (`timestamp`, `stage`, `changeId`, `tool`, `model`, `durationMs`, `exitCode`) using OpenTelemetry-aligned fields (disable with `RC_TELEMETRY=0`).
- **Personal Daily Quota & Cost Visibility**: Rather than duplicating a desktop monitor, we recommend pairing `rc-flow` with **[Nanako0129/Syrtis](https://github.com/Nanako0129/Syrtis)** (a local-first Rust + native macOS/Windows menu-bar token & quota monitor supporting 25+ coding agents).

---

## References & Lineage

`rc-flow` was synthesized after individually auditing **196 relevant skills and protocols** across 8 upstream repositories (full ledger in [docs/audit/skill-audit-matrix.md](./docs/audit/skill-audit-matrix.md) and trade-off rationale in [docs/audit/synthesis-decisions.md](./docs/audit/synthesis-decisions.md)):

| Upstream Reference | What We Adopted & Why | How We Adapted / Compensated Weaknesses |
| :--- | :--- | :--- |
| **[Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec)** | Delta-based `changes/` vs. `domains/` vs. `archive/` SDD state model, `WHEN/THEN` behavioral scenarios, `## Purpose` domain summaries, grouped numbered `tasks.md`, overridable Markdown templates, and TypeScript CLI ergonomics. | Added permanent Spec IDs (`LOT-A1b` + `[REMOVED]` tombstones), `delta/test.md` (L1/L2/L3), `# Covers:` deterministic `rc lint`, mandatory Migration checks, `findings/`, and `rc-tidy` domain consolidation. |
| **[obra/superpowers](https://github.com/obra/superpowers)** | `brainstorming`, strict Red-Green-Refactor `test-driven-development`, `systematic-debugging`, `verification-before-completion`, and fresh-context subagent isolation. | Stripped mandatory `using-git-worktrees` coupling; scoped strict TDD to per-task L1 slices (with pragmatic L2/L3 separation); added graceful degradation for single-session harnesses. |
| **[addyosmani/agent-skills](https://github.com/addyosmani/agent-skills)** | `interview-me`, `incremental-implementation`, `deprecation-and-migration`, `code-simplification`, WebPerf/A11y/DevTools frontend checks, and the **3-tier `evals/` architecture**. | Compressed verbose 300–400 line prompts into tight ~40–55 line skills; anchored execution to persistent `specs/`; generalized `evals/` to `agy`/Claude/Codex with A/B bake-offs and drift baselines. |
| **[backnotprop/pstack](https://github.com/backnotprop/pstack)** & `pstack-original` (Lauren Tan / poteto) | `/architect` (types/contracts first), `/interrogate` (proven-finding-only adversarial review), `/blast-radius`, `/no-prose` (blinded ablation), `/correct` (lint ratchet ladder), `/benchmark-checklist`, `create-verification-skill`, and top engineering principles (`encode-lessons-in-structure`, `prove-it-works`, `sequence-verifiable-units`, `fix-root-causes`, `boundary-discipline`, `type-system-discipline`). | Distilled 60+ skills into `AGENTS.md` invariants and focused core skills (`rc-plan`, `rc-review`, `rc-overlay-guide`, `rc-eval`); replaced Cursor-only multi-model orchestration with cross-harness role protocols. |
| **[mattpocock/skills](https://github.com/mattpocock/skills)** | `grill-me`, two-axis `code-review` (Standards + Spec alignment), crisp `pr` formatting, vertical-slice `tdd`, deep-module design, and `writing-for-agents` style. | Cherry-picked only high-signal engineering patterns; excluded unrelated personal/course/blog skills to prevent catalog bloat. |
| **[autoresearch](https://github.com/uditgoenka/autoresearch)** | Bounded autonomous metric loop (`results.tsv`, safety invariants), **`fork-and-flush`** plateau escape, **`behavior-preserving-optimization`**, `regression` stability gate, and deterministic script seams. | Integrated as Track B (`rc-research` → `specs/research/`) bridged cleanly into Track A (`rc-plan`) so winning experiments undergo formal engineering, migration, and review before shipping. |
| **[Auto-claude-code-research-in-sleep (ARIS)](https://github.com/wanshuiyin/Auto-claude-code-research-in-sleep)** | `ablation-planner`, `experiment-audit` (anti-cheating checks), `integrity-forensics`, `system-profile`, and human-gated skill optimization (`meta-optimize` / `meta-apply`). | Excluded ~70 academic paper/patent/LaTeX publishing skills as out of scope; deferred GPU/SSH queue and WandB monitors to Future Work / repo-local overlays. |
| **[Nanako0129/Syrtis](https://github.com/Nanako0129/Syrtis)** | Recommended companion for local-first desktop token/quota visibility across 25+ coding agents. | Paired with `rc-flow`'s lightweight per-change JSONL stage telemetry rather than rebuilding a menu-bar monitor. |

---

## Development & Verification

```bash
npm run typecheck   # Strict TypeScript check
npm run lint        # ESLint across src/, evals/, tests/
npm test            # Vitest unit & end-to-end CLI lifecycle tests
npm run build       # Compile TypeScript -> dist/
node bin/rc.js lint # Dogfood rc lint on rc-flow skills
```
