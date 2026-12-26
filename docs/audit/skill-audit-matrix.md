# Reference Skill Audit Matrix

This document records the individual audit of every relevant skill and protocol across the 8 reference repositories studied during the design of **`rc-flow`**.

> **Audit Criteria**
> - **ADOPT**: Core pattern incorporated directly into `rc-flow` (CLI or Skill).
> - **MERGE**: Valuable mechanics combined with complementary skills from other repos to eliminate weaknesses.
> - **ADAPT**: Concept retained but redesigned to fit `rc-flow` (e.g., decoupling worktree locks, adding cross-harness graceful degradation, or turning prose into deterministic `rc lint` checks).
> - **DEFER**: High potential value, logged for **Future Work** (e.g., GPU queue orchestration or formal verification) so v0.1 stays lean.
> - **REJECT**: Redundant, overly verbose, harness-locked, or out of scope for `rc-flow`.

---

## Summary Counts

| # | Repository | Audited Items | Adopted / Merged / Adapted | Deferred | Rejected / Out-of-Scope |
| :-: | :--- | :---: | :---: | :---: | :---: |
| 1 | `OpenSpec` | 13 skills (+ CLI) | 8 | 1 | 4 |
| 2 | `superpowers` | 15 skills | 8 | 1 | 6 |
| 3 | `agent-skills` | 26 skills (+ evals/cmds) | 15 | 2 | 9 |
| 4 | `pstack` (& `pstack-original`) | 63 skills (incl. 24 principles) | 38 | 7 | 18 |
| 5 | `mattpocock/skills` | 39 skills | 11 | 2 | 26 |
| 6 | `autoresearch` | 21 protocols & references | 11 | 3 | 7 |
| 7 | `Auto-claude-code-research-in-sleep` (ARIS) | 19 engineering-research skills (+ 70 academic paper/patent excluded) | 7 | 7 | 5 (+ 70 academic) |
| **Total** | **8 Repositories** | **196 individually audited** | **98** | **23** | **75 (+ 70 academic)** |

---

## 1. `OpenSpec` (13 Skills + CLI Architecture)

| Skill | Lines | Strengths | Weaknesses / Blindspots | Compensating Mechanism | Verdict | Target in `rc-flow` | Ablation Link |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- | :---: |
| `openspec-explore` | 368 | Read-only discovery discipline; never mutates code during investigation. | Verbose (368 lines); lacks structured one-question-at-a-time interviewing. | Merge with `superpowers/brainstorming` + `agent-skills/interview-me` + `mattpocock/grill-me`. | **MERGE** | `rc-explore` | C1 |
| `openspec-propose` | 187 | Generates proposal, design, delta specs, and tasks cleanly in one change folder. | No permanent Spec IDs; no Migration requirement; no `test.md` delta; weak architecture skeleton. | Add `openspec-levelup` Spec IDs (`SYS-A1b`), `delta/test.md` (L1/L2/L3), `pstack/architect`, Migration section. | **ADAPT** | `rc-plan` | H1, H5 |
| `openspec-apply-change` | 219 | Clear task-by-task execution anchored to `tasks.md`. | Only ticks checkboxes; no per-task TDD; polluted context; self-review blindspots; no `# Covers:`. | Add `rc-gate` before apply, fresh-context `rc apply`, per-task L1 TDD, `# Covers: <ID>`, `findings/`. | **ADAPT** | `rc-apply` + `rc apply` CLI | H2, H3 |
| `openspec-verify-change` | 226 | Compares implementation against proposed specs before archiving. | Prose-only verification; cannot deterministically detect orphan IDs or missing test coverage. | Replace mechanical checks with deterministic `rc lint` + `pstack/principle-prove-it-works`. | **ADAPT** | `rc lint` CLI + `rc-review` | H1, H4 |
| `openspec-archive-change` | 245 | Moves completed change into dated `archive/` and merges delta specs. | Does not merge `test.md` deltas or check domain sprawl (fragmentation over time). | Merge `delta/test.md` too; warn when domains > 20 and route to `rc-tidy`. | **ADAPT** | `rc-archive` + `rc archive` CLI | H1 |
| `openspec-sync-specs` | 293 | Syncs delta specs without archiving. | Rarely needed when changes stay small; creates split-brain risk between `changes/` and `domains/`. | Keep changes small; archive cleanly when merged. | **REJECT** | — | — |
| `openspec-bulk-archive-change` | 390 | Handles archiving multiple parallel changes. | High complexity (390 lines) for an edge case. | Defer until multi-change archive conflicts become frequent. | **DEFER** | Future `rc archive --all` | — |
| `openspec-new-change` | 101 | Scaffolds a new change directory. | Better handled deterministically by CLI than an LLM skill. | Implement directly in TypeScript CLI `rc new <type> <id> <slug>`. | **ADAPT** | `rc new` CLI | — |
| `openspec-continue-change` | 141 | Incremental artifact stepping. | Adds unnecessary command surface when `rc-plan` handles revisions cleanly. | Fold incremental refinement into `rc-plan`. | **REJECT** | — | — |
| `openspec-ff-change` | 139 | Fast-forward artifact generation. | Duplicates `openspec-propose`. | Single `rc-plan` command removes ceremony. | **REJECT** | — | — |
| `openspec-update-change` | 112 | Reconciles revised plan artifacts. | Redundant as a separate skill. | Fold into `rc-plan` revision loop after `rc-gate`. | **MERGE** | `rc-plan` | — |
| `openspec-onboard` | 524 | Interactive guided tutorial. | Massive (524 lines); inflates skill catalog. | Replace with concise `README.md` Quick Start. | **REJECT** | — | — |
| `openspec` | 68 | Entrypoint router for config/help. | Handled by `AGENTS.md` + `rc --help`. | Deterministic CLI help + concise `AGENTS.md`. | **ADAPT** | `templates/AGENTS.md` + `rc --help` | — |

---

## 2. `superpowers` (15 Skills)

| Skill | Lines | Strengths | Weaknesses / Blindspots | Compensating Mechanism | Verdict | Target in `rc-flow` | Ablation Link |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- | :---: |
| `brainstorming` | 355 | Strong divergent ideation & assumption surfacing before coding. | **Hard-coupled to `using-git-worktrees`**; verbose (355 lines); overlaps with spec writing. | Strip worktree lock; trim to concise read-only discovery + 1-question-at-a-time loop handing off to `rc-plan`. | **ADAPT** | `rc-explore` | C1 |
| `test-driven-development` | 330 | Strict Red-Green-Refactor discipline with strong anti-rationalization guardrails. | Verbose; lacks L1/L2/L3 tier distinction (not every K8s/hardware check is a cheap unit test). | Pair with `pstack/tdd` pragmatism + `openspec-levelup` L1/L2/L3 tiers + `# Covers: <ID>`. | **MERGE** | `rc-apply` | C2, H3 |
| `systematic-debugging` | 283 | Disciplined 4-phase root-cause investigation before any fix attempt. | Long prompt; misses falsification loop structure for distributed/K8s bugs. | Combine with `agent-skills/debugging-and-error-recovery` + `autoresearch/debug` falsification loop. | **MERGE** | `rc-debug` | C4 |
| `verification-before-completion` | 120 | Iron law: run verification commands and inspect real output before claiming success. | Prose-only; needs deterministic lint & test coverage integration. | Merge with `pstack/principle-prove-it-works` + `rc lint` gate. | **ADOPT** | `rc-apply` + `rc-review` + `rc-principles` | H4 |
| `subagent-driven-development` | 344 | Fresh-context subagent isolation per task with two-stage review. | Harness-dependent (fails on Copilot CLI / Codex without native subagents). | Adopt role-contract pattern with graceful degradation (subagents on Claude/Antigravity; `rc apply` fresh session on Codex/Copilot). | **ADAPT** | `rc-apply` + `rc apply` CLI | H2 |
| `receiving-code-review` | 205 | Prevents blind performative agreement; enforces technical verification of review feedback. | Too large as a standalone skill. | Distill core anti-sycophancy rule into `rc-review` & `rc-principles`. | **MERGE** | `rc-review` | C3 |
| `requesting-code-review` | 69 | Triggers pre-merge review against requirements. | Replaced by structured `rc-review` + `rc-pr`. | Fold into `rc-review`. | **MERGE** | `rc-review` | — |
| `dispatching-parallel-agents` | 167 | Pattern for fanning out independent tasks concurrently. | Risky when tasks share mutable state; harness-dependent. | Note as optional optimization in `rc-apply` only when tasks have disjoint file sets. | **DEFER** | Future parallel `rc-apply` | — |
| `using-git-worktrees` | 190 | Isolates branches in worktrees. | High workflow friction (user explicitly rejected mandatory worktree coupling). | Explicitly excluded; never require worktrees. | **REJECT** | — | — |
| `writing-plans` | 204 | Structured task breakdown format. | Duplicates `rc-plan` (`specs/changes/`). | Replaced by `rc-plan` + `rc new`. | **REJECT** | — | — |
| `executing-plans` | 346 | Inline plan execution fallback. | Duplicates `rc-apply`. | Absorbed into `rc-apply` inline mode. | **MERGE** | `rc-apply` | — |
| `finishing-a-development-branch` | 286 | Merge/PR/cleanup branch checklist. | Duplicates `rc-pr` + `rc-archive`. | Replaced by `rc-pr` + `rc-archive`. | **REJECT** | — | — |
| `using-superpowers` | 65 | Meta-router requiring skill invocation on every turn. | Over-eager triggering burns tokens on trivial questions. | Replace with lightweight `AGENTS.md` + Tier-2 tested descriptions. | **REJECT** | — | — |
| `writing-skills` | 399 | Authoring guide for skills. | Overly long; superseded by `pstack/no-prose` + `rc-eval` + `mattpocock/writing-for-agents`. | Use `rc-eval` + `rc-verify`. | **REJECT** | — | — |
| `diagnosing-superpowers` | 121 | Debugging superpowers-specific failures. | Repo-specific. | Replaced by `rc-eval` drift & trigger diagnostics. | **REJECT** | — | — |

---

## 3. `agent-skills` (26 Skills + Evals Architecture)

| Skill | Lines | Strengths | Weaknesses / Blindspots | Compensating Mechanism | Verdict | Target in `rc-flow` | Ablation Link |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- | :---: |
| `interview-me` | 235 | One-question-at-a-time extraction to ~95% confidence before planning. | Can drag on for clear requirements. | Merge into `rc-explore` with fast-exit when scope is already sharp. | **MERGE** | `rc-explore` | C1 |
| `idea-refine` | 195 | Divergent + convergent exploration of rough concepts. | Overlaps heavily with `interview-me` and `brainstorming`. | Distill 2-variant comparison step into `rc-explore`. | **MERGE** | `rc-explore` | C1 |
| `incremental-implementation` | 249 | Thin vertical slices; one verifiable commit/unit at a time. | Lacks OpenSpec `tasks.md` & Spec ID binding. | Merge with `pstack/principle-sequence-verifiable-units` into `rc-apply`. | **MERGE** | `rc-apply` | H3 |
| `test-driven-development` | 400 | Thorough Red-Green-Refactor guide + good eval cases. | Very verbose (400 lines); mixes unit and integration indiscriminately. | Distill + bound with L1/L2/L3 tiers; test head-to-head in C2 bake-off. | **MERGE** | `rc-apply` | C2, H3 |
| `code-review-and-quality` | 403 | Multi-axis review rubric (correctness, security, maintainability, tests). | Verbose; generates prose suggestions without proving findings via execution. | Pair with `pstack/interrogate` ("prove every finding by running code") + test in C3 bake-off. | **MERGE** | `rc-review` | C3 |
| `code-simplification` | 331 | Clarity-over-cleverness refactoring pass preserving behavior. | Too long (331 lines) as a separate mandatory stage. | Distill concise simplification checklist into `rc-review` post-correctness pass. | **MERGE** | `rc-review` | C3 |
| `debugging-and-error-recovery` | 302 | Structured fault isolation + recovery patterns. | Overlaps with `superpowers/systematic-debugging`. | Merge strongest diagnostics into `rc-debug` + test in C4 bake-off. | **MERGE** | `rc-debug` | C4 |
| `deprecation-and-migration` | 252 | Zero-downtime expand-contract DB & API migration patterns. | Standalone doc easily forgotten during feature design. | Embed mandatory Migration & Compatibility checklist into `rc-plan` (`design.md`) and enforce presence via `rc lint`. | **ADOPT** | `rc-plan` + `rc lint` | H5 |
| `accessibility-engineering` | 133 | Pragmatic WCAG 2.2 AA audit + manual verification reminder. | Frontend-only; shouldn't clutter backend/infra sessions. | Bundle into optional `rc-frontend` skill. | **MERGE** | `rc-frontend` | — |
| `performance-optimization` | 267 | Measure-before-optimize across frontend, backend, queries. | Overlaps with `rc-research` for backend/ML tuning. | Put Web/CWV checks in `rc-frontend`; backend/algo profiling in `rc-research`. | **MERGE** | `rc-frontend` + `rc-research` | — |
| `browser-testing-with-devtools` | 319 | Real browser DOM/console/network verification via DevTools. | Frontend-only L2 check. | Fold into optional `rc-frontend` as L2 frontend verification guide (task-based routing across `agent-browser`, Chrome DevTools, and Playwright). | **MERGE** | `rc-frontend` | — |
| `shipping-and-launch` | 338 | Pre-launch checklist, rollback readiness, staged rollout safety. | Verbose; mixes org-specific release ops with PR creation. | Distill rollback & CI/CD checklist into `rc-pr`. | **MERGE** | `rc-pr` | — |
| `git-workflow-and-versioning` | 360 | Clean atomic commits, conventional commit format, PR hygiene. | Too long (360 lines). | Distill concise commit/PR format rules into `rc-pr`. | **MERGE** | `rc-pr` | — |
| `doubt-driven-development` | 245 | Fresh-context adversarial challenge on non-trivial decisions. | Duplicates `rc-gate` & `pstack/interrogate`. | Absorb fresh-context skeptic stance into `rc-gate`. | **MERGE** | `rc-gate` | H2 |
| `api-and-interface-design` | 369 | Boundary contracts, versioning, backwards compatibility. | Verbose; duplicates `pstack/architect` + `boundary-discipline`. | Absorb contract stability checks into `rc-plan`. | **MERGE** | `rc-plan` | H5 |
| `security-and-hardening` | 216 | Input validation, auth, secrets, injection hardening. | Better as a concise review lens than a 216-line standalone skill. | Add concise security axis to `rc-review` & `rc-pr`; defer dedicated red-team skill. | **DEFER** | `rc-review` (summary) / Future | — |
| `observability-and-instrumentation` | 238 | Structured logging, metrics, tracing, alerting for production code. | Application-level telemetry (distinct from agent workflow telemetry). | Defer as optional domain skill; note in `rc-plan` checklist. | **DEFER** | Future | — |
| `spec-driven-development` | 307 | Generic PRD/spec writing before coding. | Stateless; lacks `domains/` vs `changes/` vs `archive/` & permanent Spec IDs. | Superseded by `rc-plan` + `specs/` state model. | **REJECT** | — | — |
| `planning-and-task-breakdown` | 259 | Atomic task breakdown. | Superseded by `rc-plan` `tasks.md` with L1/L2/L3 tags. | Superseded by `rc-plan`. | **REJECT** | — | — |
| `constraint-driven-development` | 319 | Written quality bar contract. | Prose rules decay; better encoded as deterministic lints (`rc lint` + project linters). | Replaced by `rc lint` + `pstack/correct`. | **REJECT** | — | — |
| `context-engineering` | 355 | Session context management advice. | Overly long; core principle is 12 lines in `pstack/principle-guard-the-context-window`. | Replaced by `rc-principles` + `rc apply` fresh session. | **REJECT** | — | — |
| `documentation-and-adrs` | 324 | ADR & doc-drift tracking. | Handled structurally by `specs/domains/*/design.md` + `rc archive`. | Replaced by `specs/` structure. | **REJECT** | — | — |
| `frontend-ui-engineering` | 346 | General UI implementation guidance. | Too broad/opinionated for a core workflow kit. | User already has dedicated frontend skills when needed. | **REJECT** | — | — |
| `ci-cd-and-automation` | 395 | Generic CI pipeline authoring. | Repo-specific; belongs in project overlay rather than core flow. | Keep generic CI check in `rc-pr`. | **REJECT** | — | — |
| `source-driven-development` | 218 | Verify APIs against official docs before coding. | Good habit, but doesn't warrant a 218-line standalone skill. | Distill 1-line invariant into `rc-explore` / `rc-plan`. | **REJECT** | — | — |
| `using-agent-skills` | 194 | Routing meta-skill. | Replaced by lean `AGENTS.md` + Tier 2 trigger testing. | Replaced by `templates/AGENTS.md`. | **REJECT** | — | — |
| *(Architecture)* `evals/` 3-tier system | — | **Outstanding** 3-tier eval design: Structural (T1), TF-IDF Trigger Collision (T2), Headless Trace Grading w/ `--record`/`--regrade` & Pressure Cases (T3). | Tied to `claude -p` only; lacks A/B bake-off & frontier-model drift diffing. | Adopt & extend for `agy` (`gemini-4-neon-medium`) + `claude` + `codex`, adding A/B bake-offs, component ablation, and drift baselines. | **ADOPT** | `evals/` + `rc-eval` | All |

---

## 4. `pstack` & `pstack-original` (63 Skills incl. 24 Principles & 3 Automations)

> **Diff Note (`pstack` vs `pstack-original`)**: `pstack` (curated mirror) adds `no-prose`, `reframe`, and `automations/benny/*` on top of `pstack-original`. All 58 core skills are shared; `no-prose` is a major upgrade and directly adopted into `rc-eval`.

### 4A. Workflow & Utility Skills (36 Skills + 3 Automations)

| Skill | Lines | Strengths | Weaknesses / Blindspots | Compensating Mechanism | Verdict | Target in `rc-flow` | Ablation Link |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- | :---: |
| `architect` | 11 | Ultra-concise! Traces touched systems, sketches 2 competing type/contract shapes, picks single-owner simplest shape before coding. | Assumes stateless chat; doesn't persist contracts to a spec file. | Embed directly into `rc-plan` so chosen types/contracts land in `design.md`. | **ADOPT** | `rc-plan` | H5 |
| `interrogate` | 31 | **Gold standard adversarial review**: *"A finding survives only when a run proves it. Leave out anything you did not run."* Kills review noise. | Relies on Cursor worktree fan-out & multi-model config (`setup-pstack`). | Adopt proven-finding rule in `rc-review`; use subagent fan-out on Claude/Antigravity and single-agent adversarial pass on Copilot/Codex. | **ADAPT** | `rc-review` | C3, H4 |
| `blast-radius` | 50 | Finds breakage outside the diff and proves safety with real execution. | Can be skipped unless anchored to a workflow gate. | Integrate into `rc-gate` (pre-implementation risk) & `rc-review` (post-implementation check). | **ADOPT** | `rc-gate` + `rc-review` | H2 |
| `no-prose` | 46 | Audits agent-facing prose, converts enforceable rules into types/lints/tests, prunes remaining prose via **blinded ablation** with pre-registered prune rules. | Manual orchestration. | Directly power `rc-eval` (`drift` & `optimize` modes) and `rc lint`. | **ADOPT** | `rc-eval` + `rc lint` | All |
| `correct` | 32 | Escalation ladder for repeated AI mistakes: Architecture → Types → Lint (error names fix) → Test → Docs last; prove check fails on a real violation. | Requires manual trigger. | Embed into `rc-review` ("ratchet check") & `findings/` follow-up. | **ADOPT** | `rc-review` + `rc-principles` | H4 |
| `unslop` | 40 | Sharp checklist stripping AI tells and filler from prose & code. | Writing-focused; needs code-slop counterparts (dead wrappers, swallowed errors). | Combine code unslop with `agent-skills/code-simplification` in `rc-review`; embed prose unslop in `rc-docs`, `skills/rc-eval/RULE.md`, and Tier 1 warnings. | **MERGE** | `rc-review` + `rc-docs` + `rc-eval/RULE.md` | C3, H4 |
| `benchmark-checklist` | 39 | Vets perf measurements (limiters, repeatability, errors, did real work happen) before trusting a speedup. | Easy to forget during automated optimization loops. | Embed directly into `rc-research` and `rc-eval` metric validation. | **ADOPT** | `rc-research` + `rc-eval` | C5, H6 |
| `tdd` | 42 | Pragmatic scoping: use TDD when test target is cheap/local; don't force fake mocks on integration-heavy paths. | Too lenient if agent rationalizes skipping L1 unit tests. | Combine with `superpowers/tdd` strictness on L1 + `openspec-levelup` L1/L2/L3 split; test in C2 bake-off. | **MERGE** | `rc-apply` | C2, H3 |
| `create-verification-skill` | 44 | Teaches how to build a repo-local live verification skill driving the real app. | Needs template for K8s / AI inference overlays without leaking company IP. | Adapt into `rc-verify` + `skills/rc-verify/templates/`. | **ADAPT** | `rc-verify` | — |
| `maintain-verification-skill` | 39 | Periodic drift check keeping repo-local verification skills honest against code changes. | Separate maintenance command. | Fold periodic drift detection into `rc-tidy` (delegating updates to `rc-verify`). | **MERGE** | `rc-verify` + `rc-tidy` | — |
| `show-me-your-work` | 82 | Append-only TSV decision trail (`what, why, evidence, result`) for unattended work. | Overlaps with `autoresearch`'s `results.tsv`. | Unify TSV schema in `rc-research` & `evals/results.tsv`. | **MERGE** | `rc-research` + `evals/` | — |
| `arena` | 48 | Spawns N parallel competing candidates and grafts the best parts. | High token cost + harness-dependent worktree orchestration. | Reserve as optional technique inside `rc-plan` (contested architecture) & `rc-research` (`fork-and-flush`). | **DEFER** | Optional in `rc-plan` / Future | — |
| `in-your-own-words` | 7 | Restate user intent plainly before acting. | Micro-skill (7 lines). | Fold into `rc-gate` & `rc-review` framing step. | **MERGE** | `rc-gate` + `rc-review` | — |
| `reflect` | 17 | Mines active transcript for durable learnings and routes to concrete skill edits. | Risk of uncontrolled skill bloat without ablation. | Integrate into `rc-eval` (`optimize` mode) gated by ablation prune rule. | **ADAPT** | `rc-eval` | — |
| `technical-writing` | 70 | Diátaxis + Google developer style + concise English syntax. | Docs-focused. | Package concise Diátaxis + developer style + prose unslop into optional `rc-docs` supporting skill for `README*` and `docs/`. | **ADOPT** | `rc-docs` | — |
| `create-formal-verification-skill` | 43 | TLA+/Lean 4 formal verification generation. | Niche; high setup cost for general repos. | Defer for high-criticality distributed state machines. | **DEFER** | Future Work | — |
| `maintain-formal-verification-skill` | 58 | Keeps TLA+/Lean 4 models synced with code. | Pairs with above. | Defer with formal verification. | **DEFER** | Future Work | — |
| `statechart` | 138 | TLC / Lean 4 model visualizer to Mermaid. | Niche formal methods tool. | Defer with formal verification. | **DEFER** | Future Work | — |
| `figure-it-out` | 52 | Open-ended hypothesis playbook for huge migrations. | Overlaps with `rc-explore` + `rc-plan` + `rc-research`. | Defer; core dual-track covers 95% of cases. | **DEFER** | Future Work | — |
| `swarm` | 43 | Fan out N parallel workers and aggregate. | Harness-specific; overlaps with native Antigravity/Claude subagents. | Defer to native harness primitives. | **DEFER** | Future Work | — |
| `recall` | 41 | Reconstructs recent working context from history & shared records. | Mostly solved by `rc status` + `specs/changes/` + `specs/findings/`. | Replace with deterministic `rc status`. | **ADAPT** | `rc status` CLI | — |
| `automate-me` | 112 | Mines past transcripts to generate a personal `-mode` skill. | Out of scope for team-shared `rc-flow` core. | Defer as personal convenience. | **DEFER** | Future Work | — |
| `poteto-mode`, `poteto-help`, `setup-pstack` | 373 | Master orchestrator, help, and Cursor multi-model `.mdc` config. | Conflicts directly with `rc-flow` workflow & Cursor-centric model config. | Replaced by `rc-flow` pipeline & `rc` CLI. | **REJECT** | — | — |
| `bro`, `how`, `why`, `teach`, `reframe`, `sharpen`, `ketchup`, `ketchup-video`, `make-bot-ui`, `no-comments`, `typescript-best-practices` | 371 | Conversational helpers, video summaries, Grok bot UI, language-specific TS rules. | Personal UX helpers or language-specific; keep `rc-flow` language-agnostic & focused. | Keep `rc-flow` core lean; users can add language-specific overlays per repo. | **REJECT** | — | — |
| `automations/benny/*` (3 skills) | 815 | Slack bug triage & automated repro PR bot. | Company/Slack-bot specific automation. | Out of scope for core CLI workflow. | **REJECT** | — | — |

### 4B. `pstack` Engineering Principles (24 `principle-*` Skills)

| Principle | Lines | Audit Assessment | Verdict | Target in `rc-flow` |
| :--- | :---: | :--- | :---: | :--- |
| `principle-encode-lessons-in-structure` | 11 | **Crown jewel**: Turn recurring rules into lints/types/tests instead of more prompt prose. | **ADOPT** | `rc lint` + `rc-principles` + `rc-review` |
| `principle-prove-it-works` | 11 | Verify against real artifact/output, never proxy or "it compiles". | **ADOPT** | `rc-principles` + `rc-apply` + `rc-review` |
| `principle-sequence-verifiable-units` | 13 | Each small unit ends in a green verifiable state; failing test first, then fix. | **ADOPT** | `rc-apply` + `rc-principles` |
| `principle-fix-root-causes` | 14 | Trace symptom to first failure point; no band-aid guards for illegitimate states. | **ADOPT** | `rc-debug` + `rc-principles` |
| `principle-test-behavior-not-implementation` | 16 | Assert user-observable behavior so tests catch regressions and survive refactors. | **ADOPT** | `rc-apply` + `rc-principles` |
| `principle-type-system-discipline` | 15 | Make illegal states unrepresentable; parse external data at boundaries. | **ADOPT** | `rc-plan` + `rc-principles` |
| `principle-boundary-discipline` | 11 | Concentrate validation at system boundaries; keep core logic pure. | **ADOPT** | `rc-plan` + `rc-principles` |
| `principle-guard-the-context-window` | 12 | Route bulk reads/checks to subagents; keep main thread concise. | **ADOPT** | `rc-principles` + `rc-apply` |
| `principle-explain-the-number` | 14 | Never trust a benchmark/eval metric without checking limiters & validity. | **ADOPT** | `rc-research` + `rc-eval` |
| `principle-attack-the-premise` | 15 | After 2 failed fixes sharing one premise, directly test the premise itself. | **ADOPT** | `rc-debug` + `rc-gate` |
| `principle-subtract-before-you-add` | 18 | Delete dead code & stubs before layering new code on top. | **ADOPT** | `rc-apply` + `rc-review` |
| `principle-minimize-reader-load` | 15 | Collapse single-caller wrappers; shrink mutable scope. | **ADOPT** | `rc-review` |
| `principle-make-operations-idempotent` | 15 | Lifecycle commands & migrations must converge safely on retry. | **ADOPT** | `rc` CLI + `rc-plan` (K8s/migration) |
| `principle-separate-before-serializing-shared-state` | 11 | Eliminate shared mutable state before adding locks/serialization. | **ADOPT** | `rc-plan` (distributed/concurrent) |
| `principle-foundational-thinking` | 13 | Get core data structures right first so downstream logic becomes obvious. | **MERGE** | `rc-plan` (`architect` step) |
| `principle-model-the-domain` | 15 | Explicit state models over ad-hoc boolean flags across files. | **MERGE** | `rc-plan` |
| `principle-laziness-protocol` | 10 | Bias toward deletion and minimal diff. | **MERGE** | `rc-review` |
| `principle-migrate-callers-then-delete-legacy-apis` | 14 | Avoid indefinite compatibility shims for internal APIs. | **MERGE** | `rc-plan` (Migration section) |
| `principle-exhaust-the-design-space` | 9 | Compare 2–3 prototypes for novel designs. | **MERGE** | `rc-explore` / `rc-plan` |
| `principle-build-the-lever` | 14 | Script repetitive checks/edits rather than hand-editing. | **MERGE** | `rc-principles` |
| `principle-experience-first`, `principle-never-block-on-the-human`, `principle-outcome-oriented-execution`, `principle-redesign-from-first-principles` | 71 | Good heuristics, but redundant or potentially risky if applied blindly (e.g., `never-block-on-the-human` conflicts with `rc-gate` human sign-off on high-blast-radius changes). | **REJECT** | Excluded to keep `rc-principles` sharp and non-contradictory. |

---

## 5. `mattpocock/skills` (39 Skills)

| Skill(s) | Lines | Strengths | Weaknesses / Blindspots | Compensating Mechanism | Verdict | Target in `rc-flow` | Ablation Link |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- | :---: |
| `productivity/grill-me` & `grilling` | 37 | Relentless, high-signal questioning that exposes weak design assumptions fast. | Can feel confrontational without clear exit criteria. | Blend into `rc-explore` + test head-to-head in C1 bake-off. | **MERGE** | `rc-explore` | C1 |
| `engineering/code-review` | 89 | Clean **two-axis review** (Repo Standards + Spec Alignment since merge-base). | Doesn't require proving findings via execution. | Combine with `pstack/interrogate` in `rc-review` + test in C3 bake-off. | **MERGE** | `rc-review` | C3 |
| `engineering/pr` | 170 | Crisp, reviewer-friendly PR body structure focused on intent, tradeoffs, and verification. | Doesn't integrate Spec IDs or migration gates. | Combine with `rc pr` CLI template & Migration check. | **MERGE** | `rc-pr` | — |
| `engineering/tdd` | 39 | Concise vertical-slice TDD emphasis (prefer behavior/integration over brittle mocks). | Short; lacks L1/L2/L3 & `# Covers:` structure. | Fold vertical-slice emphasis into `rc-apply`. | **MERGE** | `rc-apply` | C2 |
| `engineering/diagnosing-bugs` | 138 | Clean hypothesis-driven bug diagnosis loop. | Overlaps with `superpowers/systematic-debugging` & `autoresearch/debug`. | Distill strongest steps into `rc-debug`. | **MERGE** | `rc-debug` | C4 |
| `engineering/codebase-design` & `domain-modeling` | 188 | Deep-module vocabulary (Ousterhout) + glossary/domain naming discipline. | Better as design heuristics than standalone skills. | Fold deep-module & domain naming checklist into `rc-plan` & `rc-tidy`. | **MERGE** | `rc-plan` + `rc-tidy` | H5 |
| `productivity/writing-for-agents` | 81 | Practical, concise rules for writing effective `AGENTS.md` and `SKILL.md`. | Authoring meta-skill. | Distill into maintainer-only disclosed reference `skills/rc-eval/RULE.md`, pointed to by root `AGENTS.md` and `rc-eval`. | **ADOPT** | `skills/rc-eval/RULE.md` + root `AGENTS.md` | — |
| `productivity/handoff` | 18 | Crisp cross-session handoff summary format. | Manual; `rc apply` handles context packaging automatically. | Use compact handoff format for `rc-research` → `rc-plan` & `rc-gate` → `rc-apply`. | **ADAPT** | `rc-gate` + `rc-research` | H2 |
| `misc/git-guardrails-claude-code` | 95 | Blocks destructive git commands (`push --force`, `reset --hard`, `clean -f`). | Claude Code hook-specific. | Encode safe-git invariants in `AGENTS.md` & `rc-pr`; note Claude hook as optional tip. | **ADAPT** | `templates/AGENTS.md` | — |
| `in-progress/setup-ts-deep-modules` | 102 | Enforces module boundaries with `dependency-cruiser` (structural lint!). | TS-only. | Reference as concrete example inside `rc-review` ("encode architecture rules as lint"). | **DEFER** | Example in `rc-review` | — |
| `engineering/wayfinder` | 128 | Multi-session decision-ticket map for huge initiatives. | Heavy external tracker dependency. | Defer for multi-month epic orchestration. | **DEFER** | Future Work | — |
| Remaining 26 skills (`ask-matt`, `grill-with-docs`, `implement*`, `improve-codebase-architecture`, `prototype`, `research`, `retro`, `setup-matt-pocock-skills`, `to-spec`, `to-tickets`, `triage`, `wizard`, `in-progress/*`, `misc/migrate-to-shoehorn`, `misc/scaffold-exercises`, `productivity/teach`, `to-questionnaire`, `wait-what`) | 1,680+ | Personal productivity utilities, course scaffolding, blog-writing pipelines, or tracker-coupled workflows. | Duplicates `rc-flow` core or unrelated to software/R&D workflow. | Exclude to keep `rc-flow` clean and focused. | **REJECT** | — | — |

---

## 6. `autoresearch` (21 Protocols & Reference Files)

| Protocol / Reference | Lines | Strengths | Weaknesses / Blindspots | Compensating Mechanism | Verdict | Target in `rc-flow` | Ablation Link |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- | :---: |
| `SKILL.md` + `autoresearch.md` | 260 | Bounded autonomous iteration loop (`modify → verify → keep/discard`), `results.tsv` logging, `handoff.json`, strict safety invariants (never push/deploy unapproved). | Doesn't bridge winners into a formal team spec/PR lifecycle. | Adopt core loop in `rc-research` and bridge winners into `rc-plan` via `specs/research/`. | **ADOPT** | `rc-research` | C5 |
| `references/fork-and-flush.md` | 153 | **Major breakthrough for plateau escape**: forks K fresh-context branches from best incumbent (half random, half Advisor-guided) after stagnation. | Needs budget caps on slow GPU/K8s verify commands (`Forks: 2`). | Adopt in `rc-research` with configurable `Forks: K` & `--no-fork`; test in H6 ablation. | **ADOPT** | `rc-research` | C5, H6 |
| `references/behavior-preserving-optimization.md` | 61 | Separates ranking metric (latency/throughput) from independent correctness/behavior evidence so optimization can't cheat by breaking behavior. | Often skipped in naive metric loops. | Make **mandatory** in `rc-research`; test in C5 bake-off & H6 ablation. | **ADOPT** | `rc-research` | C5, H6 |
| `regression.md` | 111 | Baseline vs. candidate stability gate outputting `STABLE / UNSTABLE`. | Needs multi-run variance awareness. | Integrate as final verification gate in `rc-research` and in `rc-eval` drift check! | **ADOPT** | `rc-research` + `rc-eval` | C5 |
| `evals.md` | 119 | Analyzes `*-results.tsv` for trends, plateaus, and regressions. | Focused only on autoresearch loops. | Adapt into `rc-eval` & `evals/run-evals.ts` reporting. | **ADAPT** | `rc-eval` + `evals/` | — |
| `debug.md` | 98 | Hypothesis → test → falsify → repeat loop for stubborn bugs. | Overlaps with `superpowers/systematic-debugging`. | Merge falsification loop into `rc-debug` + test in C4 bake-off. | **MERGE** | `rc-debug` | C4 |
| `probe.md` | 117 | Multi-persona requirement interrogation until saturation. | Heavy (15 iterations) for everyday tasks. | Distill lightweight multi-perspective edge-case probe into `rc-gate`. | **ADAPT** | `rc-gate` | — |
| `plan.md` | 102 | Converts natural-language goal into validated `Scope`, `Metric`, `Verify` config + Round-0 dry-run. | Research-only setup. | Embed as Phase 0 (Setup & Round-0 Dry-Run) inside `rc-research`. | **ADOPT** | `rc-research` | C5 |
| `references/orchestrator-routing.md` | 90 | **Key architectural lesson**: Keep routing & plateau/ceiling state transitions in a deterministic script/CLI seam, not LLM prose! | Complex 50-cycle autonomous orchestrator exceeds safe engineering scope. | Apply deterministic-seam principle to `rc` CLI (`rc lint`, `rc archive`, `rc pr`, `evals/run-evals.ts`). | **ADAPT** | `rc` CLI + `evals/` | — |
| `scenario.md` | 107 | Generates edge cases across 12 dimensions. | Verbose as a standalone command. | Distill compact edge-case checklist into `rc-plan` (`delta/test.md` authoring). | **MERGE** | `rc-plan` | — |
| `security.md` + `security-checklist.md` | 178 | STRIDE + OWASP audit checklist. | Heavy dedicated audit loop. | Defer as optional Future Work security specialist skill. | **DEFER** | Future Work | — |
| `reason.md` + `reason-judge-protocol.md` | 197 | Adversarial debate with blind judges until convergence. | High token cost. | Borrow **blind judge + order counterbalancing** hygiene for `evals/` & `rc-eval`; defer full debate loop. | **ADAPT** | `evals/` + `rc-eval` | — |
| `predict.md` + `predict-personas.md` | 160 | 5 expert personas debate before implementation. | Overlaps with `rc-gate` & `probe`. | Defer. | **DEFER** | Future Work | — |
| `fix.md`, `improve.md`, `learn.md`, `ship.md` | 478 | Overlapping software-delivery subcommands duplicating `rc-apply`, `rc-explore`, `rc-pr`. | Duplicates Track A (`rc-flow` already handles deterministic engineering via `specs/`). | Exclude to keep Track A vs. Track B cleanly separated. | **REJECT** | — | — |

---

## 7. `Auto-claude-code-research-in-sleep` / ARIS (19 Engineering-Research Skills Audited)

> **Scope Note**: ARIS contains 89 unique base skills (mirrored across Codex/Gemini folders to 199 files). Per agreed scope, **70 purely academic publishing/patent/LaTeX/poster/rebuttal skills** (`arxiv`, `alphaxiv`, `citation-*`, `claims-drafting`, `comm-lit-review`, `deepxiv`, `embodiment-description`, `figure-*`, `formula-derivation`, `grant-proposal`, `invention-structuring`, `jurisdiction-format`, `lean-formalize`, `novelty-check`, `openalex`, `overleaf-sync`, `paper-*`, `patent-*`, `pixel-art`, `prior-art-search`, `proof-*`, `rebuttal`, `render-html`, `research-lit`, `research-wiki`, `resubmit-pipeline`, `semantic-scholar`, `slides-polish`, `specification-writing` *(patent spec)*, `wiki-enrich`, `writing-systems-papers`, etc.) are **Out-of-Scope (Academic Publishing)** and excluded. Below is the individual audit of all **19 engineering-research / meta-optimization skills**:

| Skill | Lines | Strengths | Weaknesses / Blindspots | Compensating Mechanism | Verdict | Target in `rc-flow` | Ablation Link |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- | :---: |
| `ablation-planner` | 123 | Structured ablation matrix design (control vs. single-component removals, clear hypotheses). | Framed around academic paper tables. | Adapt into `evals/ablation-plan.md`, `rc-eval`, and `rc-research` ablation step. | **ADAPT** | `rc-eval` + `rc-research` | All |
| `experiment-audit` | 322 | **High-value anti-cheating audit**: checks for fake ground truth, metric normalization fraud, phantom results, insufficient scope. | Heavy cross-model MCP dependency. | Distill integrity checklist into `rc-research` (before reporting winner) & `rc-eval`. | **ADAPT** | `rc-research` + `rc-eval` | C5, H6 |
| `integrity-forensics` | 284 | Span-anchored evidence ledger verifying every claim traces to raw output. | Paper-claim oriented. | Combine with `pstack/principle-prove-it-works` in `rc-research` & `rc-eval`. | **MERGE** | `rc-research` + `rc-eval` | — |
| `meta-optimize` | 450 | Outer-loop harness optimization proposing `SKILL.md` edits from usage/eval logs. | Complex (450 lines); ARIS-specific log schema. | Adapt concept into `rc-eval` (`optimize` mode) paired with `pstack/no-prose` ablation gate. | **ADAPT** | `rc-eval` | — |
| `meta-apply` | 152 | Safety gate: skill corpus mutations require explicit evidence + human approval before landing. | ARIS-specific. | Adopt **human-approval-required** invariant inside `rc-eval` before mutating any `SKILL.md`. | **ADOPT** | `rc-eval` | — |
| `analyze-results` | 30 | Concise statistical comparison & table generation from experiment outputs. | Minimal. | Fold into `rc-research` reporting template (`specs/research/`). | **MERGE** | `rc-research` | — |
| `system-profile` | 103 | Systematic profiling checklist (CPU, GPU, memory, interconnect bottlenecks). | Hardware/ML focused. | Embed bottleneck-first profiling step in `rc-research` (great for AI inference engines). | **MERGE** | `rc-research` | C5 |
| `dse-loop` | 296 | Design space exploration parameter sweep loop (EDA/architecture). | Overlaps with `autoresearch` loop. | Defer multi-dimensional grid/Bayesian DSE as Future Work under `rc-research`. | **DEFER** | Future (`rc-research` sub-skill) | — |
| `experiment-plan` | 249 | Claim-driven experiment roadmap. | Heavy for quick optimization loops; overlaps with `autoresearch/plan`. | Defer for large multi-week ML experiments. | **DEFER** | Future (`rc-research` sub-skill) | — |
| `experiment-queue` | 431 | SSH multi-seed GPU job queue with OOM-aware retry & race prevention. | Infra-specific (SSH/screen/GPU clusters). | Defer as Future Work / repo-local overlay for GPU/K8s training clusters. | **DEFER** | Future / Repo Overlay | — |
| `run-experiment` | 340 | Deploy ML jobs to local, SSH, Vast.ai, or Modal. | Cloud-provider specific. | Defer as repo-local overlay (your projects use K8s). | **DEFER** | Future / Repo Overlay | — |
| `monitor-experiment` | 140 | Poll long-running training runs & collect logs. | Infra-specific. | Defer as repo-local overlay. | **DEFER** | Future / Repo Overlay | — |
| `training-check` | 145 | WandB health checks (NaN, loss divergence, idle GPU). | WandB/training-specific. | Defer as repo-local overlay for training repos. | **DEFER** | Future / Repo Overlay | — |
| `result-to-claim` | 344 | Judges which claims experimental data actually supports vs. missing evidence. | Paper-claim framing + Codex MCP lock. | Defer full skill; core skeptic check covered by `experiment-audit` in `rc-research`. | **DEFER** | Future Work | — |
| `experiment-bridge`, `research-implement-feature`, `research-pipeline`, `research-refine`, `specification-writing` | 2,462 | Full academic paper-to-code pipelines or patent spec drafting (`specification-writing` is for patent filings). | Massively verbose; conflicts with `rc-flow`'s `rc-research` → `rc-plan` bridge. | Replaced by clean `specs/research/` → `rc-plan` handoff. | **REJECT** | — | — |
