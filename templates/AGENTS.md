# Agent Engineering Guidelines (`rc-flow`)

> Single source of truth for AI coding agents across **Claude Code** (`CLAUDE.md` symlink), **Codex**, **GitHub Copilot** (`.github/copilot-instructions.md` symlink), and **Antigravity**.

## Workflow Backbone

This repository uses **`rc-flow`** (`specs/` + `.agents/skills/`):
- **Track A (Deterministic Engineering)**:
  `rc-explore` → `rc-plan` → `rc-gate` → *(fresh context)* `rc-apply` → `rc-review` → `rc-pr` → `rc-archive`
- **Track B (Empirical R&D / Optimization)**:
  `rc-research` → `specs/research/` → `rc-plan`
- **Fast-Track (Small Low-Risk Edits)**:
  Single-file, localized edits with **no** API/DB/schema change and **no** new Spec ID may skip `rc-gate` and fresh-context launch, while still running real tests and `rc lint`.

## Non-Negotiable Rules

1. **Specs & Permanent IDs**: All shipped capabilities live in `specs/domains/`. Register capability codes (≤ 4 uppercase chars) in `specs/README.md`. Never renumber deleted Spec IDs—mark them `[REMOVED]`. Use parent IDs (`SYS-A1`) in `spec.md` and optional lowercase sub-test-items (`SYS-A1a`, `SYS-A1b`) in `test.md` / `# Covers:`.
2. **`specs/` vs `docs/` Authority**: `specs/domains/` is the Agent-first behavioral SSOT (`spec.md` + `test.md`); `docs/` and `README*` are human-first narrative (author or polish with `rc-docs`). If `docs/` conflicts with `specs/` or code, `specs/` and code win—log `rc finding` to sync `docs/`.
3. **Test Traceability (L1 / L2 / L3)**:
   - **L1** (unit / mock integration): Implement per task inside `rc-apply` (TDD Red-Green-Refactor) and tag tests with `# Covers: <SPEC-ID>` or `// Covers: <SPEC-ID>`. Keep L1 fast and parallel-safe (isolated temp dirs/ephemeral ports; mock sleeps and external CLIs).
   - **L2** (E2E / API / browser / K8s / real service): Verify against a real environment; never claim L2 passed via mocks.
   - **L3** (hardware / manual): List explicitly for operator sign-off.
4. **Migration & Compatibility**: Every `specs/changes/*/design.md` MUST fill `## Migration & Compatibility` (replace `TBD` with real steps or explicit `None`).
5. **Deterministic Gate**: Run `rc lint` before opening any PR or archiving a change.
6. **Anti-Scope-Creep**: Log unrelated bugs or tech debt discovered mid-task via `rc finding "<title>"` instead of bundling them into the current change. Triage open findings with `rc finding list --open`, link resolved findings under `Resolves Findings` in `proposal.md` via `/rc-plan` (auto-archived on `rc archive`), or close manually via `rc finding close <F-ID>`.
7. **Git Safety**: Never force-push, rewrite shared history, `reset --hard`, or deploy without explicit human approval.
8. **Always-On Engineering Invariants**:
   - **Prove It Works**: Run real checks and inspect actual output; never claim done from memory or "it compiles".
   - **Fix Root Causes**: Trace failures to the first divergence; avoid defensive band-aids for illegitimate states.
   - **Boundary & Type Discipline**: Validate external inputs strictly at boundaries; make illegal internal states unrepresentable.
   - **Subtract Before Adding & Encode Lessons**: Delete dead code first, minimize reader load, and escalate repeated mistakes into **Architecture → Types → Lint → Test → Docs last**.
   - **Unslop & Minimal Prose**: Keep `AGENTS.md`, repo-local skills, and docs concrete, concise, and free of AI filler. Never duplicate what code, types, or linters enforce; verify claims against real behavior.

## Verification Commands
<!-- Fill in repo-specific commands so agents never guess how to verify changes: -->
<!-- - Test (L1): `npm test` -->
<!-- - Typecheck / Lint: `npm run typecheck && npm run lint` -->
<!-- - Build: `npm run build` -->

## Docs Index (Human Overview & Quick Scout)
<!-- Link key human-facing architecture docs or runbooks under docs/ for fast onboarding: -->
<!-- - `docs/architecture.md`: High-level system topology and data flow -->

## L2/L3 Verification Overlays (Repo-Local)
<!-- List project-specific verification skills stored in .agents/skills/ (scaffold via `rc-verify`, audit via `rc eval`, wire symlinks via `rc link`). -->
<!-- For user-facing web UI changes, `rc-apply` / `rc-review` also invoke `rc-frontend`. Examples: -->
<!-- - `k8s-verify`: Verify rollout health, pod logs, and endpoints in dev/staging cluster -->
<!-- - `inference-smoke-test`: Verify live AI inference payload schema and latency ceiling -->
