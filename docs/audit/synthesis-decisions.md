# Synthesis & Architecture Decisions

This document explains how the 196 individually audited skills in [skill-audit-matrix.md](./skill-audit-matrix.md) were distilled into **`rc-flow`** (1 TypeScript CLI + 8 primary workflow skills + 6 supporting skills) while eliminating duplication, prompt bloat, and harness lock-in.

---

## 1. Core Weakness-Compensation Pairs

Every major reference repository excels in one dimension and leaves a clear blindspot in another. `rc-flow` deliberately pairs complementary mechanisms to close each gap:

| Reference Strength | Identified Weakness / Friction | Compensating Mechanism in `rc-flow` |
| :--- | :--- | :--- |
| **`OpenSpec`** structured `changes/` + delta specs + `archive/` | Domain sprawl over time; no permanent Spec IDs; no test traceability (`tasks.md` checkboxes only); missing Migration checks; polluted context during `apply`. | `specs/domains/` + `specs/README.md` (≤4-char codes) + permanent IDs (`SYS-A1b`, `REMOVED` tombstones) + `delta/test.md` (L1/L2/L3) + `# Covers: <ID>` + mandatory `Migration & Compatibility` + deterministic `rc lint` + `rc-tidy`. |
| **`superpowers`** `brainstorming` & strict `test-driven-development` | Hard-coupled to `using-git-worktrees`; verbose prose; rigid TDD ignores costly L2/L3 (K8s/hardware) realities. | Strip worktree dependency completely; scope strict Red-Green-Refactor TDD to **L1** per-task execution inside `rc-apply`, paired with `pstack/tdd` pragmatism and separate L2/L3 gates. |
| **`pstack`** `/architect`, `/interrogate`, `/no-prose`, `/correct`, 24 principles | Heavy Cursor/multi-model assumptions (`setup-pstack`); 60+ skills cause discovery overhead; `/poteto-mode` fights structured spec state. | Distill core invariants directly into `AGENTS.md` and stage skills (no separate `rc-principles` trigger overhead); keep `/architect` in `rc-plan`, `/interrogate` (proven-finding rule) + `/correct` (lint ratchet) in `rc-review`, `/no-prose` blinded ablation in `rc-eval`; add graceful single-model degradation for Copilot/Codex. |
| **`agent-skills`** clean SDLC coverage, frontend audits, and 3-tier `evals/` | Stateless (no persistent domain spec truth); long 300–400 line skills; `evals/` tied to `claude -p` without A/B bake-offs or model-drift baselines. | Anchor execution to `specs/`; compress skills to high-signal concise English; generalize 3-tier `evals/` to Antigravity (`agy`), Claude Code, and Codex with A/B bake-offs, component ablation, and drift baselines. |
| **`mattpocock/skills`** `grill-me`, two-axis `code-review`, concise `pr` & `writing-for-agents` | Sprawling 39-skill catalog mixing personal writing, courses, and external issue-tracker workflows. | Cherry-pick only the 8 highest-leverage engineering patterns (`grill-me`, Standards+Spec review axes, PR format, vertical-slice TDD, deep modules, agent-writing style). |
| **`autoresearch`** metric loop + `fork-and-flush` + `behavior-preserving-optimization` | Ends at an experiment folder; no formal handoff into multi-person specs, migrations, or code review. | Integrate as Track B (`rc-research` → `specs/research/`) with a first-class handoff into Track A (`rc-plan`). |
| **`ARIS`** `ablation-planner`, `experiment-audit`, `meta-optimize` / `meta-apply` | ~80% focused on academic paper/patent publishing; heavy MCP coupling. | Adopt only engineering-research rigor (ablation design, anti-cheating experiment audit, human-gated skill self-optimization in `rc-eval`); defer GPU queue/WandB tools to Future Work / repo-local overlays. |

---

## 2. Final `rc-flow` Architecture Map

### Deterministic CLI (`rc` / `rc-flow` — TypeScript, Zero Token Cost)
Owns everything that **must never rely on LLM memory**:
- `rc init` / `rc link` — Project scaffolding and safe per-skill cross-harness symlinks (`AGENTS.md`, `CLAUDE.md`, `.claude/skills/<name>`, `.github/copilot-instructions.md`, `.agents/skills`), safe stale managed symlink cleanup on rename/removal, plus `.gitignore` hygiene checks.
- `rc new <type> <id> <slug>` — Issue-aligned change scaffolding with `Migration & Compatibility`, optional `--finding F-NNN` linkage (`- **Resolves Findings**:`), and L1/L2/L3 task templates.
- `rc lint` — Structural ratchet validating capability codes, Spec IDs, `REMOVED` tombstones, multi-language `# Covers: <ID>` test annotations, uncovered L1 requirements, finding reference warnings, Migration sections, and skill frontmatter.
- `rc eval` — Deterministic Tier 1 (frontmatter, line/token budget, AI prose-slop, optional `--english-only`) and Tier 2 (pairwise description collision detection, optional `--triggers` routing accuracy) skill evaluation engine shared with `evals/`.
- `rc apply <change-id>` — Fresh-context launcher (solving auto-`/new` across Claude Code, Codex, Copilot CLI, and Antigravity).
- `rc pr <change-id>` — Pre-PR lint + L1/L2/L3 & Migration check + Conventional Commit & PR/MR draft generator.
- `rc archive <change-id>` — Deterministic `delta/` merge (`spec.md` + `test.md`) into `specs/domains/`, automatic resolution/archival of declared `specs/findings/` items to `specs/findings/archive/`, and move to `specs/archive/`.
- `rc finding` (`create` / `list` / `close`) & `rc status` — Monotonic numbered discovery lifecycle (`specs/findings/` + `specs/findings/archive/`) and workspace dashboard (open/closed findings + domain sprawl warnings).

### 8 Primary Workflow Skills (100% English)
1. `rc-explore` — Read-only discovery + 1-question-at-a-time ideation (zero worktree lock).
2. `rc-research` — Track B bounded metric loop + `fork-and-flush` + behavior-preserving guard + anti-cheating audit.
3. `rc-plan` — Architect-first contracts + Migration checklist + permanent Spec IDs + L1/L2/L3 `test.md` + `tasks.md` (and `research → plan` bridge).
4. `rc-gate` — Independent pre-implementation review against Issue, `specs/domains/`, and blast radius → Go/No-Go brief for human sign-off.
5. `rc-apply` — Fresh-context execution adapting to `feat` (SDD-guided per-task L1 TDD) vs. `bug` (failing-repro-test-first), `# Covers: <ID>`, `findings/`, and L2/L3 verification.
6. `rc-review` — Proven-finding adversarial interrogation + Standards/Spec dual-axis review + unslop/simplify + lint-ratchet escalation.
7. `rc-pr` — CI/CD readiness, rollback/migration check, commit & PR/MR draft.
8. `rc-archive` — Final verification, deterministic delta merge, post-archive lint, and domain-sprawl check.

### 6 Supporting Skills (100% English)
1. `rc-debug` — Systematic hypothesis-falsification root-cause debugging with a Phase 2 Fast-Track scope gate (escalating non-Fast-Track fixes to `rc new bug` → `rc-plan`).
2. `rc-tidy` — Progressive domain consolidation (10–20 domains), `specs/findings/` triage (`rc finding list`/`close`), and periodic drift-checking of repo-local verification skills (delegating updates to `rc-verify`).
3. `rc-frontend` — Frontend UI L2 browser verification (task-based routing across `agent-browser`, Chrome DevTools, and Playwright with fail-closed L3 reporting), Core Web Vitals performance audit, and WCAG 2.2 AA accessibility checks.
4. `rc-docs` — Human-facing technical documentation & README authoring/polishing (`Diátaxis` mode selection, concise developer style, prose unslop, and repo-fact verification).
5. `rc-verify` — Blueprint and bundled templates (`skills/rc-verify/templates/`) for authoring and maintaining IP-free, repo-local L2/L3 verification skills (e.g., `k8s-verify`, `inference-smoke-test`).
6. `rc-eval` — *(Installed under `rc init --skills all`)* Continuous 3-tier skill evaluation (`rc eval`), **frontier-model drift detection** (both regressions & newly prunable scaffolding), A/B benchmarking, disclosed agent-prose ruleset (`skills/rc-eval/RULE.md`), and human-gated skill optimization.

---

## 3. Future Work (Explicitly Deferred)
- Multi-change bulk archive (`rc archive --all`)
- Parallel disjoint-task subagent fan-out in `rc-apply`
- Formal verification skill generator (TLA+ / Lean 4 from `pstack`)
- Multi-dimensional GPU/SSH experiment queue & WandB monitor (from `ARIS` — better implemented as repo-local overlays on K8s/training clusters)
- Dedicated STRIDE/OWASP red-team security skill (from `autoresearch/security`)
- OpenTelemetry (OTel) exporter adapter for team-wide workflow telemetry dashboards (complementing local JSONL logging & `Nanako0129/Syrtis` desktop quota tracking)
