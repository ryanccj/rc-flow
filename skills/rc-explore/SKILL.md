---
name: rc-explore
description: "Read-only discovery, brainstorming, and one-question-at-a-time requirement clarification before planning a change. Use when an idea is vague, requirements are ambiguous, or you want to explore a codebase without editing files."
version: "0.1.0"
category: primary
---

# rc-explore — Read-Only Discovery & Brainstorming

Turn an ambiguous request into sharp, agreed requirements without modifying code or creating worktrees.

## Invariants
- **Read-only**: NEVER edit source files, run destructive commands, or create git worktrees during exploration.
- **One question per turn**: Ask at most 1–2 focused, decision-changing questions at a time. Never dump a wall of questions.
- **Ground in real code**: Inspect the relevant files and `specs/domains/` before hypothesizing. Cite exact file paths.
- **Fast exit**: If the goal is already concrete and unambiguous, skip prolonged interviewing and hand off directly to `rc-plan`.

## Workflow

1. **Scout the Ground Truth**
   - Skim `docs/` (or `AGENTS.md`'s Docs Index) first if present to build a fast high-level mental model.
   - Read `specs/README.md` and relevant `specs/domains/<domain>/spec.md` & `test.md` as the authoritative behavioral contract (if `docs/` conflicts with `specs/` or code, trust `specs/` and code).
   - Inspect touched modules across layers (Frontend, Backend, DB, Peripheral Systems, AI Inference, K8s) to surface real constraints and existing patterns.

2. **Clarify Intent & Surface Hidden Assumptions**
   - Restate the user's goal in 2–3 plain sentences (`in-your-own-words`).
   - Ask the single highest-leverage unanswered question (scope boundary, failure mode, non-functional constraint, or consumer impact).
   - Challenge weak premises constructively; if an assumption contradicts the codebase, quote the code and ask which should win.

3. **Compare 2 Candidate Directions (when non-trivial)**
   - Present 2 distinct approaches with explicit trade-offs (complexity, blast radius, migration cost, reversibility) and state your recommendation.

4. **Hand Off Cleanly**
   - Summarize: **Goal**, **Agreed Scope (In / Out)**, **Key Constraints**, **Affected Domains**, and **Recommended Change Type** (`feat`, `bug`, `refactor`, `perf`, or Track B `rc-research` if optimal parameters/algorithms are unknown).
   - Hand off directly to **`/rc-plan`** with the recommended `type`, `id` (if known), `slug`, and `domain`.
