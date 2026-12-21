---
name: rc-gate
description: "Independent pre-implementation plan review gate that cross-examines a change proposal, design, Spec IDs, blast radius, and test tiers against the originating issue and existing specs/domains/ before human approval to apply."
version: "0.1.0"
category: primary
---

# rc-gate — Independent Plan & Blast-Radius Review Gate

Challenge a drafted plan in `specs/changes/<change-id>/` with fresh skepticism before a single line of production code is written.

## Role & Isolation
- Act as an **independent Reviewer**, not the plan's author.
- On harnesses supporting subagents (Claude Code, Antigravity), run this gate in a fresh read-only subagent so author bias does not leak.
- **Read-only**: Never edit production code. Report findings and a Go/No-Go summary for the human operator.

## Review Checklist

1. **Intent & Issue Alignment (`in-your-own-words`)**
   - Restate the originating issue/goal and compare against `proposal.md` (including `## Affected Domains`) and `delta/*/spec.md`.
   - Flag missing acceptance criteria, unrequested scope creep, or ambiguous requirements.

2. **Premise & Domain Consistency**
   - Cross-check `delta/*/spec.md` against existing `specs/domains/` for contradictions, duplicated capabilities, or unregistered codes.
   - Apply **attack-the-premise**: Is this solving the root problem, or papering over a deeper design flaw?

3. **Blast Radius & Contract Safety**
   - Trace callers, downstream services, DB tables, inference schemas, and K8s manifests outside the immediate change.
   - Review `design.md` `## Risks & Mitigations` and confirm `## Migration & Compatibility` handles rolling updates and rollback safely.
   - Block approval if `design.md` `## Open Questions` contains unresolved blocking unknowns that would alter specs, architecture, or tasks.
   - Reject designs that introduce hidden shared mutable state or dual sources of truth.

4. **Testability & L1/L2/L3 Realism**
   - Verify every new Spec ID has a concrete test entry in `delta/*/test.md`.
   - Flag L2/L3 behaviors falsely labeled as L1 (which would tempt the implementer to mock away the real system).
   - For `bug` changes, confirm Task 1 reproduces the bug with a failing test first.

5. **Deterministic Check**
   - Run `rc lint --change <change-id>` and include the exact pass/fail result.

## Output Format (Concise Operator Brief)
- **Verdict**: `APPROVE` | `REVISE` | `BLOCK`
- **Restated Intent**: 2 sentences.
- **Blocking Issues** (must fix in `rc-plan` before apply): bullet list with file & Spec ID citations.
- **Non-Blocking Risks / Notes**: brief items to watch during `rc-apply`.
- **Next Step**: If `APPROVE`, instruct the operator to start a fresh context via `rc apply <change-id>` (or `/new` + `rc-apply`).
