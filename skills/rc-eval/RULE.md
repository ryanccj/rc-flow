# Agent Prose & Skill Rules

Disclosed ruleset for authoring, auditing, and pruning agent-facing documents (`.agents/skills/*/SKILL.md`, `AGENTS.md`, and sibling reference files). Loaded via `rc-eval`.

## 1. Unslop (High-Signal Prose)

- Use concrete, everyday words: `use`, not `utilize` or `leverage`; `is`/`has`, not `serves as` or `boasts`.
- Name exact commands, files, flags, and symbols rather than synonyms or vague descriptions.
- Cut AI filler (`in order to`, `it is important to note`), buzzwords (`delve`, `pivotal`, `showcase`, `vibrant`, `seamless`), forced triads, decorative metaphors, and bold labels that restate their own line.
- Write active voice, one idea per sentence.

## 2. No Over-Description (`no-prose` & Context Budget)

- **Encode in structure first**: Escalate repeatable rules through **Architecture → Types → Lint / Tests → Prose last**. Prove the new check fails on a violation, then delete the replaced prose completely.
- **Do not cache the environment**: Leave facts the agent can inspect in one lookup (`package.json` scripts, directory trees, `--help` output) to the repo. Document only unwritten conventions, decisions, and gotchas.
- **Respect the Two Loads**:
  - *Context load*: always-loaded text (`AGENTS.md`, model-invoked `description`) spends tokens and attention on every turn. Front-load leading words, write **one trigger per genuinely distinct branch**, and cut redundant synonyms.
  - *Cognitive load*: user-invoked skills and split files require humans to remember them. Spend this only where explicit human choice matters.
- **Use Progressive Disclosure & Co-location**: Keep ordered steps and universal rules in `SKILL.md`; push branch-only or deep reference into sibling files reached via an explicit context pointer. Group a concept's rules and caveats under one heading.
- **Prefer positive framing**: State the target behavior directly ("write one-line invariants") rather than negations that prime the unwanted habit. Reserve prohibitions for hard safety guardrails and pair them with the positive target.
- **Write checkable completion criteria**: End each phase with a verifiable, exhaustive done condition so the agent cannot rush past legwork.

## 3. Verified Effectiveness (`prove-it-works` & Ablation)

- **Delete no-ops whole**: Remove any sentence the target model already obeys by default instead of trimming words. Settle disagreements by running evals, not debate.
- **Stay inside budgets**: Keep skills hard-capped at `<= 130` lines and `<= 1800` tokens (target `35–55` lines for supporting skills). Prefer English for cross-model transferability (enforce with `rc eval --english-only` where required).
- **Run deterministic gates on every edit**: Run `rc eval` (plus `--triggers <file>` when trigger cases exist) and `rc lint` with zero description collisions (`<= 0.72`), `>= 90%` Rank-1 accuracy (when configured), and zero frontmatter or budget errors.
- **Gate behavioral changes on evidence**: Material prompt tuning or new rules require blinded Tier 3 A/B or ablation proof (`>= +15%` critical expectation gain or `>= 1` critical defect caught without `> 2×` token cost) and explicit human approval (`meta-apply`).

## 4. Skill Mechanics & Cross-Harness Parity

- **Invocation choice**: Keep a skill model-invoked when agents or other skills must discover it autonomously; set `disable-model-invocation: true` only for strictly manual skills to pay zero context load.
- **Workflow invariants**: Keep handoffs in-agent (`/rc-plan`, `/new` + `/rc-apply`—no terminal script detours), never require `git worktree`, and degrade gracefully from subagents (Antigravity, Claude Code) to single-session role protocols (Codex, Copilot CLI).
- **Single source of truth**: Define each rule once; reference it rather than duplicating it across skills.
