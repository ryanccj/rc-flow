---
name: rc-plan
description: "Author structured change specifications, architect-first type and API contracts, migration and compatibility checklists, permanent Spec IDs, L1/L2/L3 test plans, and verifiable task breakdowns under specs/changes/. Also bridges rc-research winners into engineering plans."
version: "0.1.0"
category: primary
---

# rc-plan — Architect-First Specification & Task Planning

Produce a complete, verifiable engineering plan under `specs/changes/<type>-<id>-<slug>/` before writing production code.

## Preconditions
- If `specs/changes/<type>-<id>-<slug>/` does not exist, confirm any missing metadata (`type`, `id`, `slug`, `domain`) and run `rc new <type> <id> <slug> --domain <domain>` yourself.
- **Fast-Track check**: If the change is a localized single-file fix with no API/DB/schema impact and no new Spec ID, follow Fast-Track in `AGENTS.md` instead of authoring a full heavyweight plan.
- Read `specs/README.md` to reuse existing domain codes (≤4 uppercase chars, e.g., `SYS`, `INF`, `K8S`). Only propose a new code if no existing domain fits.
- If bridging from Track B, read the winning `specs/research/.../report.md` and cite its metrics and constraints in `proposal.md`.

## Workflow

### 1. Proposal (`proposal.md`)
- State the concrete problem, issue link, **Affected Domains** (matching `delta/<domain>/` and `specs/README.md`), explicit **In Scope / Out of Scope**, and any `specs/research/` reference.
- When the change resolves open `specs/findings/` items, fill `- **Resolves Findings**: F-NNN` (or pass `--finding F-NNN` to `rc new`) so `rc archive` closes and archives them automatically.

### 2. Architect-First Design (`design.md`)
Apply **architect**, **boundary-discipline**, and **type-system-discipline**:
- **Context & Technical Non-Goals**: Capture technical constraints and boundaries without restating `proposal.md`.
- **Trace touched layers**: Map every affected boundary (Frontend, Backend, DB, Peripheral Systems, AI Inference, K8s).
- **Sketch 2 candidate shapes** (types, signatures, module boundaries, state ownership) for any non-trivial change; pick the shape where each piece of state has one owner, illegal states are unrepresentable, and callers know least.
- **Risks & Mitigations**: Document concrete failure modes and operational hazards (`- **[Risk]** -> Mitigation`).
- **Mandatory `## Migration & Compatibility` section** (checked by `rc lint`):
  - Database / schema migration (prefer zero-downtime expand-contract)
  - API / inference payload backward compatibility during rolling deployments
  - K8s config / rollout & rollback steps
  - Replace every default `TBD` placeholder with concrete steps or explicit `None`—`rc lint` rejects missing, blank, or `TBD`/`TODO` entries.
- **Open Questions**: List only genuinely deferrable unknowns (resolve blocking questions before `rc-gate`).

### 3. Delta Specification (`delta/<domain>/spec.md`)
- For brand-new domains, fill `## Purpose` (1–2 sentences describing domain ownership; `rc archive` promotes it into `specs/domains/<domain>/spec.md`).
- Assign permanent requirement IDs in format `<CODE>-<SectionLetter><Number>` (e.g., `INF-A1`, `INF-A2`), organized into `## ADDED`, `## MODIFIED`, and `## REMOVED`.
- Prefer heading blocks (`### INF-A1: <Title>`) with `GIVEN / WHEN / THEN` scenarios for behavioral requirements; use concise `MUST` bullets or tables for pure invariants, NFR thresholds, or schemas.
- **Never renumber deleted requirements**: mark removed IDs with `[REMOVED]` so historical git logs and `# Covers:` links remain auditable forever.

### 4. Delta Test Plan (`delta/<domain>/test.md`)
Map every added/modified Spec ID to explicit verification tiers. Use optional lowercase suffixes (`INF-A1a`, `INF-A1b`) when splitting one requirement into multiple test cases (`rc lint` matches them upward to `INF-A1` and verifies each L1 sub-item individually):
- **`[L1]`** Unit / Mock Integration — fast, deterministic, autonomous inside `rc-apply`.
- **`[L2]`** E2E / API / Playwright / K8s cluster / real inference smoke test — verified against a real environment.
- **`[L3]`** Hardware / Desktop GUI / Manual verification — requires operator sign-off.
- Include boundary/failure edge cases (concurrency, retries, timeout, partial rollout, invalid external input).

### 5. Verifiable Task Breakdown (`tasks.md`)
- Group work into numbered vertical slices (`## 1. <Slice>`, `- [ ] 1.1 [L1] ...`, `- [ ] 1.2 [L1] ...`), each tagged `[L1]`, `[L2]`, `[L3]`, or `N/A` (`sequence-verifiable-units`).
- Each slice MUST land its own tests and docs—never defer all testing to a final group.
- For `bug` changes, **Task 1.1 MUST be writing a failing reproduction test** before any production fix.
- For `feat` changes, each L1 slice pairs test creation (`# Covers: <ID>`) with its minimal implementation.

### 6. Pre-Gate Check
- Run `rc lint --change <change-id>` to confirm structural validity (codes, IDs, Migration section, task tiers).
- Hand off to **`rc-gate`** for independent pre-implementation review. Do NOT start writing production code until `rc-gate` approves—except changes that qualify for Fast-Track in `AGENTS.md` (localized single-file edit, no API/DB/schema change, no new Spec ID), which skip `rc-gate` as noted in Preconditions.
