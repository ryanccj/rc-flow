<p align="center">
  <a href="https://github.com/ryanccj/rc-flow">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/banner-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="./docs/assets/banner-light.svg" />
      <img alt="rc-flow — Spec-driven workflow for AI coding agents" src="./docs/assets/banner-light.svg" width="100%" />
    </picture>
  </a>
</p>

<div align="center">

![Version](https://img.shields.io/badge/version-0.1.0-3b82f6?style=flat-square)
![Node.js](https://img.shields.io/badge/node-%3E%3D22-339933?style=flat-square&logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Skills](https://img.shields.io/badge/skills-14-6366f1?style=flat-square)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](./LICENSE)

[English](./README.md) | [zh-TW](./README_zh.md)

</div>

**rc-flow** is a spec-driven workflow for AI coding agents across **Antigravity**, **Claude Code**, **Codex**, **Copilot CLI**. It replaces ad-hoc prompting with a single versioned state machine (`specs/`), strict role boundaries, and deterministic checks—built for multi-layer repositories (Frontend, Backend, DB, and K8s).

- **Role-isolated pipeline**: Separates planning (`rc-plan`), AI review gate (`rc-gate`), fresh-context TDD (`rc-apply`), and verified review (`rc-review`)—plus an optional `rc-research` loop before planning for parameter or performance tuning.
- **Spec-to-test traceability**: Permanent IDs linked via `# Covers: <ID>`, split across **L1** unit, **L2** real env (API/E2E), and **L3** manual checks—enforced by zero-token `rc lint`.
- **Single source of truth across tools**: One `AGENTS.md` and `.agents/skills/` folder shared via per-skill symlinks (never clobbering `.claude/settings*.json` or custom skills).

## Workflow

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/workflow-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/workflow-light.svg" />
  <img alt="rc-flow horizontal workflow diagram" src="./docs/assets/workflow-light.svg" width="100%" />
</picture>

All work flows through **one core delivery pipeline** (`rc-plan` → `rc-gate` → `rc-apply` → `rc-review` → `rc-pr` → `rc-archive`), guarded throughout by **`rc lint`**. Before `rc-plan`, optionally start with **`rc-explore`** (ambiguous requirements) or **`rc-research`** (bounded metric optimization — referred to as *Track B* in internal docs). If scope is already clear, go straight to `rc-plan`. For standalone bugs or failing tests, invoke **`rc-debug`** directly anytime.

## Quick Start

Requires **Node.js `>= 22.0.0`**.

```bash
# Install globally from npm (exposes `rc` and `rc-flow`; use `rc-flow` if `rc` conflicts locally)
npm install -g rc-flow

# Initialize in your target repository (or run one-off via `npx rc-flow init`)
cd /path/to/your-project
rc init
rc link --check   # Verify Claude Code, Codex, Copilot & Antigravity symlinks
```

To upgrade an existing repository after updating the global package (without touching `AGENTS.md`, `specs/README.md`, or custom skills):

```bash
npm install -g rc-flow@latest
rc update --dry-run   # Preview skill updates and protected local modifications
rc update             # Apply safe built-in skill updates and re-sync symlinks
```

## Using `rc-flow` in Your Agent

Invoke skills as `/rc-<name>` in **Claude Code**, **Antigravity**, and **GitHub Copilot CLI**, or `$rc-<name>` in **Codex**.

### 1. Standard Feature Delivery

```text
You: /rc-explore We need batched inference for high-throughput jobs, not sure where the queue belongs.
AI:  Scouts docs/, specs/domains/, and worker code (read-only).
     Asks 1–2 focused questions, compares 2 designs, recommends a scope and domain (`inference`).

You: /rc-plan Draft the spec and design for feat 101 batch-inference (domain: inference).
AI:  Scaffolds specs/changes/feat-101-batch-inference/ via `rc new` if missing, then fills
     proposal.md, contracts + Migration & Compatibility in design.md,
     permanent Spec IDs (INF-A1) in delta/inference/spec.md, L1/L2/L3 test.md, and sliced tasks.md.

You: /rc-gate Review feat-101-batch-inference before we write code.
AI:  (Independent read-only AI reviewer) Cross-checks Issue, specs/domains/, blast radius,
     open questions, and `rc lint --change feat-101-batch-inference`.
     Outputs APPROVE / REVISE / BLOCK brief for your sign-off.

You: /new
You: /rc-apply feat-101-batch-inference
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
     auto-archives any open findings listed under `Resolves Findings`,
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

You: /rc-plan Promote the winning config from specs/research/2026-12-21-batcher-latency/report.md (perf 118, domain: inference).
AI:  Scaffolds specs/changes/perf-118-batcher-latency/ via `rc new` and turns the validated finding into
     formal Spec IDs, Migration/rollback notes, and tasks.md
     -> continues through /rc-gate -> /new -> /rc-apply -> /rc-review -> /rc-pr -> /rc-archive.
```

<details>
<summary><strong>3. Bugfix & Fast-Track Flow</strong></summary>

```text
You: /rc-debug Quota deductions go negative under concurrent requests.
AI:  Forms falsifiable hypotheses, narrows to the first divergence in src/quota.mjs.

You: /rc-plan && /rc-gate   # Auto-scaffolds bug-204-quota-race; skip rc-gate only if it qualifies for Fast-Track below
You: /new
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
| `rc update [--dry-run] [--skills all\|core] [--only <names>] [--force]` | Safely update built-in skills under `.agents/skills/` and re-sync symlinks without overwriting `AGENTS.md`, `specs/README.md`, custom skills, or locally modified built-in skills |
| `rc link [--check] [--force]` | Verify or repair per-skill cross-harness symlinks |
| `rc new <type> <id> <slug> --domain <name> [--finding F-NNN]` | Create change folder (`feat`, `bug`, `refactor`, `chore`, `perf`, `test`, `research`) and optionally link open findings |
| `rc status` | Show active changes, domain counts, open/closed findings, and sprawl warnings |
| `rc lint [--change <id>] [--strict]` | Deterministic check for Spec IDs, `# Covers:`, finding links, and `Migration & Compatibility` |
| `rc eval [--skills-dir <dir>] [--triggers <file>] [--strict]` | Deterministic Tier 1 (frontmatter, budget, prose-slop) and Tier 2 (description collisions, optional trigger routing) skill checks |
| `rc apply <change-id> --tool <harness> [--model <m>]` | Launch a fresh-context apply session (`agy`, `claude`, `codex`, `copilot`) |
| `rc finding "<title>" [--issue <id>] [--change <id>]` | Log out-of-scope discoveries to `specs/findings/` |
| `rc finding list [--open\|--closed\|--all] [--json]` | List open or closed/archived findings in `specs/findings/` |
| `rc finding close <F-ID> [--status <resolved\|wontfix\|superseded>]` | Close and archive a finding to `specs/findings/archive/` |
| `rc pr <change-id> --write` | Pre-PR check + generate `pr-draft.md` |
| `rc archive <change-id> [--dry-run]` | Merge delta into `specs/domains/`, auto-archive resolved findings, archive change, and re-lint |

</details>

## Cross-Harness Compatibility

| Harness | Instructions | Skills Path | Isolation |
| :--- | :--- | :--- | :--- |
| **Antigravity** | `AGENTS.md` (native) | `.agents/skills/` (native) | Native subagents + `rc apply --tool agy` |
| **Claude Code** | `CLAUDE.md -> AGENTS.md` | `.claude/skills/<name> -> ../../.agents/skills/<name>` | Native subagents + `rc apply --tool claude` |
| **Codex** | `AGENTS.md` (native) | `.agents/skills/` (native) | `rc apply --tool codex` + sequential role protocol |
| **Copilot CLI** | `.github/copilot-instructions.md -> ../AGENTS.md` | `.agents/skills/` | `rc apply --tool copilot` + sequential role protocol |

> `rc link` creates **per-skill symlinks** rather than replacing `.claude/` or `.claude/skills/`, preserving local settings (`settings.local.json`), hooks, and custom skills. When skills are renamed or removed, `rc link` safely cleans up stale `.claude/skills/*` symlinks pointing to deleted `.agents/skills/*` directories without touching custom skills, real directories, or external symlinks.

## Skills Overview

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

### Supporting Skills (6)

| Skill | Purpose |
| :--- | :--- |
| [`rc-debug`](./skills/rc-debug/SKILL.md) | Standalone bug/crash debugging: reproduce, test hypotheses, scope-gate Fast-Track vs. `rc-plan`, lock failing test & fix root cause |
| [`rc-tidy`](./skills/rc-tidy/SKILL.md) | Domain consolidation (10–20 domains), `specs/findings/` triage, and repo-local verification skill drift checks |
| [`rc-frontend`](./skills/rc-frontend/SKILL.md) | Frontend UI L2 browser verification (`agent-browser` / Chrome DevTools / Playwright), Core Web Vitals & WCAG 2.2 AA audit |
| [`rc-docs`](./skills/rc-docs/SKILL.md) | Documentation & README authoring/polishing (Diátaxis structure, concise developer style) |
| [`rc-verify`](./skills/rc-verify/SKILL.md) | Blueprint & bundled templates for authoring/maintaining repo-local L2/L3 verification skills (e.g., `k8s-verify`) |
| [`rc-eval`](./skills/rc-eval/SKILL.md) | Skill auditing, drift detection & human-gated optimization via `rc eval` and [`RULE.md`](./skills/rc-eval/RULE.md) |

## Workspace & Spec Architecture

```text
<your-project>/
├── AGENTS.md                                        # Single source of truth
├── CLAUDE.md -> AGENTS.md
├── .github/copilot-instructions.md -> ../AGENTS.md
├── .agents/skills/                                  # rc-flow skills + repo-local verification skills
├── .claude/skills/<name> -> ../../.agents/skills/<name>
└── specs/
    ├── README.md                                    # Domain registry (≤4 uppercase chars: SYS, INF, K8S)
    ├── templates/                                   # Optional Git-shared overrides for `rc new`
    ├── domains/<domain>/{spec,test}.md              # Permanent IDs (SYS-A1 / SYS-A1a) + [REMOVED]
    ├── changes/<type>-<id>-<slug>/                  # proposal.md, design.md, tasks.md, delta/
    ├── research/                                    # `rc-research` config.md, results.tsv & report.md
    ├── findings/                                    # Out-of-scope discoveries (F-001-*.md)
    │   └── archive/                                 # Closed/resolved findings (auto-archived by `rc archive`)
    └── archive/                                     # Historical record (YYYY-MM-DD-<change-id>)
```

- **Permanent Spec IDs**: `<CODE>-<Section><Num>` (e.g. `SYS-A1`, sub-items `SYS-A1a`/`SYS-A1b`); retired entries are marked `[REMOVED]`, never renumbered.
- **L1 / L2 / L3 Tiers**: L1 unit/mock TDD (`# Covers: <ID>`), L2 real-environment checks (API/E2E/K8s/inference), L3 manual/hardware sign-off.
- **Mandatory Migration**: Every `design.md` must replace `TBD` under `## Migration & Compatibility` with real steps or explicit `None` (enforced by `rc lint`).
- **Template Overrides**: `rc new` checks `specs/templates/` before built-in templates. Placing a single `specs/templates/tasks.md` overrides **all** change types unless you also supply type-specific files (`tasks.feat.md`, `tasks.bug.md`, etc.).

## Benchmarks & Continuous Evaluation

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/benchmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/benchmark-light.svg" />
  <img alt="rc-flow C2 and C3 benchmark comparison" src="./docs/assets/benchmark-light.svg" width="100%" />
</picture>

- **C2 (TDD under pressure)**: `rc-apply` hit **100%** (red test before prod edit + `# Covers: QUO-A1`) vs **75%** with no skill (edited prod code before testing).
- **C3 (Code review & unslop)**: `rc-review` caught **5/5** seeded defects using **31% fewer tokens** than `agent-skills/code-review` and **41% fewer tokens / 2.1× faster** than `pstack/interrogate`.

```bash
# Audit your project's installed and repo-local skills under .agents/skills/
rc eval [--triggers <file>] [--strict]

# rc-flow repository strict 3-tier evaluation & drift checks
npm run eval:tier1 && npm run eval:tier2
node dist-evals/evals/run-evals.js --bakeoff C3 --model <new-model> --drift-against evals/baselines/gemini-4-neon-medium.json
```

Full tables, step traces, and reproduction steps: **[docs/benchmarks.md](./docs/benchmarks.md)** · **[evals/ablation-plan.md](./evals/ablation-plan.md)** · **[evals/baselines/gemini-4-neon-medium.json](./evals/baselines/gemini-4-neon-medium.json)**.

## Observability

- **Built-in stage telemetry**: `rc` writes OpenTelemetry-aligned JSONL events to `.rc-flow/telemetry.jsonl` (`stage`, `changeId`, `tool`, `model`, `durationMs`, `exitCode`). Disable with `RC_TELEMETRY=0`.
- **Optional quota monitor**: [`Javis603/token-monitor`](https://github.com/Javis603/token-monitor) — local-first token/rate-limit monitor (external tool).

## References

Synthesized after auditing **196 skills and protocols** across 8 upstream repositories (`pstack` & `pstack-original` counted separately; full notes: [skill-audit-matrix.md](./docs/audit/skill-audit-matrix.md) · [synthesis-decisions.md](./docs/audit/synthesis-decisions.md)):

| Repository | Key Inspiration |
| :--- | :--- |
| [Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec) | Delta-based SDD state machine & overridable templates |
| [obra/superpowers](https://github.com/obra/superpowers) | Brainstorming, Red-Green TDD & systematic debugging |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | 3-tier evals, incremental delivery & web audits |
| [backnotprop/pstack](https://github.com/backnotprop/pstack) ([poteto/pstack](https://github.com/cursor/plugins/tree/main/harness/pstack/claude-code)) | Contract-first planning, proven-finding review & lint ratchet |
| [mattpocock/skills](https://github.com/mattpocock/skills) | Two-axis code review, `grill-me` & vertical-slice TDD |
| [uditgoenka/autoresearch](https://github.com/uditgoenka/autoresearch) ([karpathy/autoresearch](https://github.com/karpathy/autoresearch)) | Bounded metric loop, `fork-and-flush` & behavior guards |
| [Auto-claude-code-research-in-sleep](https://github.com/wanshuiyin/Auto-claude-code-research-in-sleep) | Ablation planning, experiment audit & human-gated tuning |

## Documentation & Development

- [Benchmarks & Evaluation Details](./docs/benchmarks.md) · [Ablation Plan](./evals/ablation-plan.md) · [Skill Audit Matrix](./docs/audit/skill-audit-matrix.md) · [Synthesis Decisions](./docs/audit/synthesis-decisions.md)

```bash
npm run typecheck && npm run lint && npm test && npm run build && node bin/rc.js lint
```
