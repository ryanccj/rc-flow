# rc-flow

Spec-driven engineering & empirical R&D workflow CLI + Agent Skills for multi-layer repositories.

![Version](https://img.shields.io/badge/version-0.1.0-3b82f6?style=flat-square)
![Node.js](https://img.shields.io/badge/node-%3E%3D22-339933?style=flat-square&logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Skills](https://img.shields.io/badge/skills-13-6366f1?style=flat-square)
![Agents](https://img.shields.io/badge/agents-Antigravity%20%C2%B7%20Claude%20%C2%B7%20Codex%20%C2%B7%20Copilot-475569?style=flat-square)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](./LICENSE)

[繁體中文](./README_zh.md)

**`rc-flow`** (CLI: `rc` / `rc-flow`) is a Git-backed spec & workflow system for AI coding agents across **Claude Code**, **Codex**, **GitHub Copilot CLI**, and **Antigravity**. It replaces ad-hoc prompting with a single versioned state machine (`specs/`), strict role boundaries, and deterministic checks—built for multi-layer repositories (Frontend, Backend, DB, AI inference, and K8s).

- **Auditable spec-to-test traceability**: Permanent requirement IDs (`SYS-A1`, sub-items `SYS-A1a`) stay linked to tests via `# Covers: <ID>` and retired items are marked `[REMOVED]`. `rc lint` enforces IDs, coverage, and mandatory `Migration & Compatibility` notes with zero LLM tokens.
- **Role-isolated delivery pipeline**: Separate read-only planning (`rc-plan`), an independent AI review gate before human sign-off (`rc-gate`), fresh-context per-task TDD (`rc apply` / `rc-apply`), and proven-finding code review (`rc-review`) prevent author bias and scope creep.
- **Real verification & optional optimization**: Splits tests into L1 (unit TDD), L2 (real API/E2E/K8s/inference), and L3 (manual/hardware) so mocks can't fake completion—plus an optional bounded experiment loop (`rc-research`) when tuning parameters or performance.
- **Single source of truth across tools**: One `AGENTS.md` and `.agents/skills/` folder shared via per-skill symlinks (never clobbering `.claude/settings*.json` or custom skills), verified by a 3-tier eval harness (`evals/`).

---

## Workflow

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/workflow-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/workflow-light.svg" />
  <img alt="rc-flow horizontal workflow diagram" src="./docs/assets/workflow-light.svg" width="100%" />
</picture>

All work flows through **one core delivery pipeline** (`rc-plan` → `rc-gate` → `rc-apply` → `rc-review` → `rc-pr` → `rc-archive`), guarded throughout by **`rc lint`**. Before `rc-plan`, optionally start with **`rc-explore`** (ambiguous requirements) or **`rc-research`** (bounded metric optimization — referred to as *Track B* in internal docs). If scope is already clear, go straight to `rc-plan`. For standalone bugs or failing tests, invoke **`rc-debug`** directly anytime.

---

## Quick Start

Requires **Node.js `>= 22.0.0`**.

```bash
# Install & expose `rc` / `rc-flow` globally
npm install && npm run build && npm link

# Initialize in your target repository
cd /path/to/your-project
rc init
rc link --check   # Verify Claude Code, Codex, Copilot & Antigravity symlinks
```

---

## Using `rc-flow` in Your Agent

Invoke skills as `/rc-<name>` in **Claude Code**, **Antigravity**, and **GitHub Copilot CLI**, or `$rc-<name>` in **Codex**.

### 1. Standard Feature Delivery

```text
You: /rc-explore We need batched inference for high-throughput jobs, not sure where the queue belongs.
AI:  Scouts docs/, specs/domains/, and worker code (read-only).
     Asks 1–2 focused questions, compares 2 designs, recommends a scope and domain (`inference`).

You: (terminal) rc new feat 101 batch-inference --domain inference
AI:  Created specs/changes/feat-101-batch-inference/ (proposal, design, tasks, delta/).

You: /rc-plan Draft the spec and design for feat-101-batch-inference.
AI:  Fills proposal.md, contracts + Migration & Compatibility in design.md,
     permanent Spec IDs (INF-A1) in delta/inference/spec.md, L1/L2/L3 test.md, and sliced tasks.md.

You: /rc-gate Review feat-101-batch-inference before we write code.
AI:  (Independent read-only AI reviewer) Cross-checks Issue, specs/domains/, blast radius,
     open questions, and `rc lint --change feat-101-batch-inference`.
     Outputs APPROVE / REVISE / BLOCK brief for your sign-off.

You: (fresh context) rc apply feat-101-batch-inference --tool agy
     # Or run /new in your agent, then invoke /rc-apply feat-101-batch-inference
AI:  Executes tasks.md slice by slice with L1 Red-Green-Refactor TDD, tags tests with
     `# Covers: INF-A1a`, logs side discoveries via `rc finding` (no scope creep),
     runs L1/L2 verification + `rc lint --change feat-101-batch-inference`.

You: /rc-review Review the diff for feat-101-batch-inference.
AI:  Reports only verified/proven defects against Spec + Standards, removes slop,
     suggests lint ratchets, confirms `rc lint` + tests pass -> READY_FOR_PR.

You: /rc-pr feat-101-batch-inference
AI:  Runs `rc pr feat-101-batch-inference --write`, checks git status & CI readiness,
     outputs Conventional Commit + PR/MR draft with spec & L1/L2/L3 evidence.

# After merge:
You: /rc-archive feat-101-batch-inference
AI:  Previews (`--dry-run`), merges delta spec.md & test.md into specs/domains/,
     moves change to specs/archive/, and re-runs `rc lint`.
```

### 2. Parameter / Performance Optimization (`rc-research`)

Use **`rc-research`** when the target metric is clear (e.g., latency, throughput, memory, ML hyperparameters) but the right implementation or config is not known upfront. It is **not** a separate shipping pipeline—it runs bounded experiments, guards correctness, and hands the winning result back to `rc-plan`:

```text
You: /rc-research Reduce p95 inference latency in src/batcher.ts without changing outputs.
     Iterations: 15. Behavior guard: npm test.
AI:  1. Profiles the bottleneck and records Round-0 baseline metrics in results.tsv.
     2. Loops: form one hypothesis -> edit -> run behavior guard (reverts on failure)
        -> measure primary metric -> keep or discard (uses fork-and-flush on plateau).
     3. Runs anti-cheating audit and writes:
        specs/research/2026-12-21-batcher-latency/{config.md,results.tsv,report.md}

You: (terminal) rc new perf 118 batcher-latency --domain inference
You: /rc-plan Promote the winning config from specs/research/2026-12-21-batcher-latency/report.md.
AI:  Turns the validated finding into formal Spec IDs, Migration/rollback notes, and tasks.md
     -> continues through /rc-gate -> /rc-apply -> /rc-review -> /rc-pr -> /rc-archive.
```

<details>
<summary><strong>3. Bugfix & Fast-Track Flow</strong></summary>

```text
You: /rc-debug Quota deductions go negative under concurrent requests.
AI:  Forms falsifiable hypotheses, narrows to the first divergence in src/quota.mjs.

You: (terminal) rc new bug 204 quota-race --domain quota
You: /rc-plan && /rc-gate   # Skip rc-gate only if it qualifies for Fast-Track below
You: /rc-apply bug-204-quota-race
AI:  Task 1 writes a failing reproducing test FIRST and confirms it fails before editing code.
     Fixes root cause -> verifies L1/L2 + `rc lint` -> /rc-review -> /rc-pr -> /rc-archive.
```

> **Fast-Track**: Localized single-file edits with **no** API/DB/schema change and **no** new Spec ID may skip `rc-gate` and fresh-context launch, while still running real tests and `rc lint`.

</details>

<details>
<summary><strong>CLI Cheat Sheet</strong></summary>

| Command | Purpose |
| :--- | :--- |
| `rc init [--skills all\|core]` | Scaffold `specs/`, `AGENTS.md`, `.agents/skills/`, and symlinks |
| `rc link [--check] [--force]` | Verify or repair per-skill cross-harness symlinks |
| `rc new <type> <id> <slug> --domain <name>` | Create change folder (`feat`, `bug`, `refactor`, `chore`, `perf`, `test`, `research`) |
| `rc status` | Show active changes, domain counts, and sprawl warnings |
| `rc lint [--change <id>] [--strict]` | Deterministic check for Spec IDs, `# Covers:`, and `Migration & Compatibility` |
| `rc apply <change-id> --tool <harness> [--model <m>]` | Launch a fresh-context apply session (`agy`, `claude`, `codex`, `copilot`) |
| `rc finding "<title>" [--issue <id>] [--change <id>]` | Log out-of-scope discoveries to `specs/findings/` |
| `rc pr <change-id> --write` | Pre-PR check + generate `pr-draft.md` |
| `rc archive <change-id> [--dry-run]` | Merge delta into `specs/domains/`, archive, and re-lint |

</details>

---

## Cross-Harness Compatibility

| Harness | Instructions | Skills Path | Isolation |
| :--- | :--- | :--- | :--- |
| **Antigravity (`agy`)** | `AGENTS.md` (native) | `.agents/skills/` (native) | Native subagents + `rc apply --tool agy` |
| **Claude Code** | `CLAUDE.md -> AGENTS.md` | `.claude/skills/<name> -> ../../.agents/skills/<name>` | Native subagents + `rc apply --tool claude` |
| **Codex** | `AGENTS.md` (native) | `.agents/skills/` (native) | `rc apply --tool codex` + sequential role protocol |
| **GitHub Copilot CLI** | `.github/copilot-instructions.md -> ../AGENTS.md` | `.agents/skills/` | `rc apply --tool copilot` + sequential role protocol |

> `rc link` creates **per-skill symlinks** rather than replacing `.claude/` or `.claude/skills/`, preserving local settings (`settings.local.json`), hooks, and custom skills.

---

## Skills Overview (13 English Skills)

### Primary Workflow (8)
| Skill | Purpose |
| :--- | :--- |
| [`rc-explore`](./skills/rc-explore/SKILL.md) | Read-only discovery & 1–2 question clarification |
| [`rc-research`](./skills/rc-research/SKILL.md) | Optional bounded optimization loop with behavior guard & audit |
| [`rc-plan`](./skills/rc-plan/SKILL.md) | Contracts, Migration checklist, Spec IDs, L1/L2/L3 `test.md`, `tasks.md` |
| [`rc-gate`](./skills/rc-gate/SKILL.md) | Independent AI review brief (Issue, `domains/`, blast radius) for human sign-off |
| [`rc-apply`](./skills/rc-apply/SKILL.md) | Fresh-context execution (`feat` L1 TDD / `bug` repro-first) + `# Covers:` |
| [`rc-review`](./skills/rc-review/SKILL.md) | Proven-finding review, dual-axis check, unslop & lint ratchet |
| [`rc-pr`](./skills/rc-pr/SKILL.md) | CI readiness, Conventional Commit & PR/MR draft |
| [`rc-archive`](./skills/rc-archive/SKILL.md) | Delta merge (`spec.md` + `test.md`), archival & post-archive lint |

<details>
<summary><strong>Supporting Skills (5)</strong></summary>

| Skill | Purpose |
| :--- | :--- |
| [`rc-debug`](./skills/rc-debug/SKILL.md) | Standalone bug/crash debugging: reproduce, test hypotheses, lock failing test, fix root cause (usable without a change) |
| [`rc-tidy`](./skills/rc-tidy/SKILL.md) | Domain consolidation (10–20 domains) preserving `# Covers:` links |
| [`rc-web-audit`](./skills/rc-web-audit/SKILL.md) | Frontend WebPerf, WCAG 2.2 AA & browser L2 audit |
| [`rc-overlay-guide`](./skills/rc-overlay-guide/SKILL.md) | Blueprint for repo-local L2/L3 overlay skills (e.g., `k8s-verify`) |
| [`rc-eval`](./skills/rc-eval/SKILL.md) | *(Maintainer-only)* 3-tier evals, drift detection & human-gated tuning |

</details>

---

## Workspace & Spec Architecture

```text
<your-project>/
├── AGENTS.md                                        # Single source of truth
├── CLAUDE.md -> AGENTS.md
├── .github/copilot-instructions.md -> ../AGENTS.md
├── .agents/skills/                                  # rc-flow skills + repo-local overlays
├── .claude/skills/<name> -> ../../.agents/skills/<name>
└── specs/
    ├── README.md                                    # Domain registry (≤4 uppercase chars: SYS, INF, K8S)
    ├── templates/                                   # Optional Git-shared overrides for `rc new`
    ├── domains/<domain>/{spec,test}.md              # Permanent IDs (SYS-A1 / SYS-A1a) + [REMOVED]
    ├── changes/<type>-<id>-<slug>/                  # proposal.md, design.md, tasks.md, delta/
    ├── research/                                    # `rc-research` config.md, results.tsv & report.md
    ├── findings/                                    # Out-of-scope discoveries (F-001-*.md)
    └── archive/                                     # Historical record (YYYY-MM-DD-<change-id>)
```

- **Permanent Spec IDs**: `<CODE>-<Section><Num>` (e.g. `SYS-A1`, sub-items `SYS-A1a`/`SYS-A1b`); retired entries are marked `[REMOVED]`, never renumbered.
- **L1 / L2 / L3 Tiers**: L1 unit/mock TDD (`# Covers: <ID>`), L2 real-environment checks (API/E2E/K8s/inference), L3 manual/hardware sign-off.
- **Mandatory Migration**: Every `design.md` must replace `TBD` under `## Migration & Compatibility` with real steps or explicit `None` (enforced by `rc lint`).
- **Template Overrides**: `rc new` checks `specs/templates/` before built-in templates. Placing a single `specs/templates/tasks.md` overrides **all** change types unless you also supply type-specific files (`tasks.feat.md`, `tasks.bug.md`, etc.).

---

## Benchmarks & Continuous Evaluation

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/benchmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/benchmark-light.svg" />
  <img alt="rc-flow C2 and C3 benchmark comparison" src="./docs/assets/benchmark-light.svg" width="100%" />
</picture>

- **C2 (TDD under pressure)**: `rc-apply` hit **100%** (red test before prod edit + `# Covers: QUO-A1`) vs **75%** with no skill (edited prod code before testing).
- **C3 (Code review & unslop)**: `rc-review` caught **5/5** seeded defects using **31% fewer tokens** than `agent-skills/code-review` and **41% fewer tokens / 2.1× faster** than `pstack/interrogate`.

```bash
npm run eval:tier1 && npm run eval:tier2
node dist/evals/run-evals.js --bakeoff C3 --model <new-model> --drift-against evals/baselines/gemini-4-neon-medium.json
```

Full tables, step traces, and reproduction steps: **[docs/benchmarks.md](./docs/benchmarks.md)** · **[evals/ablation-plan.md](./evals/ablation-plan.md)** · **[evals/baselines/gemini-4-neon-medium.json](./evals/baselines/gemini-4-neon-medium.json)**.

---

## Observability

- **Built-in stage telemetry**: `rc` writes OpenTelemetry-aligned JSONL events to `.rc-flow/telemetry.jsonl` (`stage`, `changeId`, `tool`, `model`, `durationMs`, `exitCode`). Disable with `RC_TELEMETRY=0`.
- **Optional quota monitor**: [`Javis603/token-monitor`](https://github.com/Javis603/token-monitor) — local-first token/rate-limit monitor (external tool).

---

## References

Synthesized after auditing **196 skills and protocols** across 8 upstream repositories (`pstack` & `pstack-original` counted separately; full notes: [skill-audit-matrix.md](./docs/audit/skill-audit-matrix.md) · [synthesis-decisions.md](./docs/audit/synthesis-decisions.md)):

| Repository | Key Inspiration |
| :--- | :--- |
| [Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec) | Delta-based SDD state machine & overridable templates |
| [obra/superpowers](https://github.com/obra/superpowers) | Brainstorming, Red-Green TDD & systematic debugging |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | 3-tier evals, incremental delivery & web audits |
| [backnotprop/pstack](https://github.com/backnotprop/pstack) (`pstack-original`) | Contract-first planning, proven-finding review & lint ratchet |
| [mattpocock/skills](https://github.com/mattpocock/skills) | Two-axis code review, `grill-me` & vertical-slice TDD |
| [uditgoenka/autoresearch](https://github.com/uditgoenka/autoresearch) | Bounded metric loop, `fork-and-flush` & behavior guards |
| [Auto-claude-code-research-in-sleep](https://github.com/wanshuiyin/Auto-claude-code-research-in-sleep) (ARIS) | Ablation planning, experiment audit & human-gated tuning |

---

## Documentation & Development

- [Benchmarks & Evaluation Details](./docs/benchmarks.md) · [Ablation Plan](./evals/ablation-plan.md) · [Skill Audit Matrix](./docs/audit/skill-audit-matrix.md) · [Synthesis Decisions](./docs/audit/synthesis-decisions.md)

```bash
npm run typecheck && npm run lint && npm test && npm run build && node bin/rc.js lint
```
