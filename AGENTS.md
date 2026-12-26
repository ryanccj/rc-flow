# `rc-flow` Maintainer Guidelines

> Repository-level rules for maintaining `rc-flow` itself. For target-project templates installed by `rc init`, edit `templates/AGENTS.md`.

## Context Pointers (Read Before Editing)

- **Creating or editing `skills/*/SKILL.md`, `templates/AGENTS.md`, or agent-facing prose**: Read [`skills/rc-eval/RULE.md`](skills/rc-eval/RULE.md) first.
- **Writing or polishing `README.md`, `README_zh.md`, or `docs/`**: Follow [`skills/rc-docs/SKILL.md`](skills/rc-docs/SKILL.md).

## Maintainer Invariants

1. **Unslop, No Over-Description, Verified Effectiveness**: Apply `skills/rc-eval/RULE.md` to every skill and instruction edit. Keep skills 100% English, high-signal, and within supporting-skill density (`35–55` lines target; `<= 130` lines hard cap).
2. **Encode Lessons in Structure First**: Escalate repeatable constraints into TypeScript logic (`src/`), deterministic `rc lint` checks, `evals/graders.ts`, or Vitest tests before adding prose. Delete prose once code enforces it.
3. **In-Agent Handoffs & Zero Worktree Lock**: Keep workflow transitions in-agent (`/rc-plan`, `/new` + `/rc-apply`) with no terminal script detours in walkthroughs or skill steps. Never introduce mandatory `git worktree` coupling.
4. **Cross-Harness Parity & Symlink Safety**: Preserve compatibility across Antigravity, Claude Code, Codex, and Copilot CLI with graceful degradation when subagents are unavailable. Per-skill symlinks must never overwrite custom skills or local settings.
5. **Read-Only Reference Library**: `references/` is a gitignored study library. Never modify files under `references/` or import from it in runtime code.
6. **Repository Synchronization**: Whenever adding, renaming, or changing skill scope, update all dependent artifacts in the same change:
   - `src/commands/init.ts` (`CORE_SKILLS` / `INTERNAL_ONLY_SKILLS`)
   - `evals/cases/tier2-triggers.json`
   - `README.md`, `README_zh.md`, and `docs/audit/`
   - `tests/` (`cli-lifecycle.test.ts`, `evals-graders.test.ts`, `skill-handoffs.test.ts`)

## Verification Commands

Run the full deterministic suite before finishing any change:

```bash
npm run typecheck && npm run lint && npm test && npm run build
npm run eval:tier1 && npm run eval:tier2 && node bin/rc.js lint
```
