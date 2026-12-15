# Agent Engineering Guidelines (`rc-flow`)

> Single source of truth for AI coding agents across **Claude Code** (`CLAUDE.md` symlink), **Codex**, **GitHub Copilot** (`.github/copilot-instructions.md` symlink), and **Antigravity**.

## Workflow Backbone

This repository uses **`rc-flow`** (`specs/` + `.agents/skills/`):
- **Track A (Deterministic Engineering)**:
  `rc-explore` → `rc-plan` → `rc-gate` → *(fresh context)* `rc-apply` → `rc-review` → `rc-pr` → `rc-archive`
- **Track B (Empirical R&D / Optimization)**:
  `rc-research` → `specs/research/` → `rc-plan`

## Non-Negotiable Rules

1. **Specs & Permanent IDs**: All shipped capabilities live in `specs/domains/`. Register capability codes (≤ 4 uppercase chars) in `specs/README.md`. Never renumber deleted Spec IDs—mark them `[REMOVED]`.
2. **Test Traceability (L1 / L2 / L3)**:
   - **L1** (unit / mock integration): Implement per task inside `rc-apply` (TDD Red-Green-Refactor) and tag tests with `# Covers: <SPEC-ID>` or `// Covers: <SPEC-ID>`.
   - **L2** (E2E / API / browser / K8s / real service): Verify against a real environment; never claim L2 passed via mocks.
   - **L3** (hardware / manual): List explicitly for operator sign-off.
3. **Migration & Compatibility**: Every `specs/changes/*/design.md` MUST include `## Migration & Compatibility` (write explicit `None` if N/A).
4. **Deterministic Gate**: Run `rc lint` before opening any PR or archiving a change.
5. **Anti-Scope-Creep**: Log unrelated bugs or tech debt discovered mid-task via `rc finding "<title>"` instead of bundling them into the current change.
6. **Git Safety**: Never force-push, rewrite shared history, `reset --hard`, or deploy without explicit human approval.
7. **Encode Lessons in Structure**: If an agent repeats the same mistake twice, add a type constraint, linter rule, or automated test instead of more prompt prose.

## L2/L3 Verification Overlays (Repo-Local)
<!-- List project-specific verification skills stored in .agents/skills/, e.g.: -->
<!-- - `k8s-verify`: Verify rollout health, pod logs, and endpoints in dev/staging cluster -->
<!-- - `inference-smoke-test`: Verify live AI inference payload schema and latency ceiling -->
