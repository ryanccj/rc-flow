---
name: rc-docs
description: "Author, restructure, or polish human-facing technical documentation and READMEs using Diataxis structure, concise developer style, and prose unslop. Use for README.md, docs/, guides, tutorials, references, and architecture explanations."
version: "0.1.0"
category: supporting
---

# rc-docs — Human-Facing Technical Documentation & READMEs

Write and edit human-facing documentation (`README*`, `docs/`, guides, references, architecture explanations) so a tired engineer understands on the first read.

- **Scope boundary**: Owns human-facing `README*` and `docs/`. Use `rc-plan` for `specs/`, `rc-pr` for PR/commit drafts, and `rc-review` for code diffs.

## 1. Pick One Diátaxis Mode First

One document, one mode. Split and link instead of mixing modes:
- **Tutorial** *(learning by doing)*: State what the reader will build; every step yields a visible result. Keep explanations to one clause plus a link.
- **How-to** *(steps to a goal)*: Solve one task directly; assume competence; allow forks; name the doc by the task.
- **Reference** *(facts for lookup)*: Describe dryly, completely, and accurately; mirror the structure of the thing described.
- **Explanation** *(understanding why)*: Cover one bounded topic with context, constraints, tradeoffs, and alternatives. Opinion belongs here only.

## 2. Write for First-Read Clarity

- Cut words that do no work; prefer concrete everyday terms (`use`, not `utilize`) and real symbol, file, flag, or command names.
- Give concrete specifics over vague warnings ("a column rename breaks rolling deploys", not "schema changes can cause issues").
- Put conditions and warnings before the step they guard. Use sentence-case headings that state the point, numbered lists for sequences, and bullets otherwise. Put code in code font and UI labels in **bold**.
- For English docs: address the reader as "you" in present tense and active voice; keep one instruction per sentence (`<= 25` words); place modifiers (`only`, `not`) beside what they modify; make every `it`/`this`/`they` point to one obvious noun; skip `simply`/`easy`/`quickly`, idioms, and `etc.`.

## 3. Run a Prose Unslop Pass

- Strip AI tells: buzzwords (`delve`, `leverage`, `crucial`, `pivotal`, `showcase`, `underscore`, `landscape`, `vibrant`, `serves as`), filler (`in order to`, `it is important to note`), fake-scale ranges (`from X to Y`), forced triads, decorative emojis, em-dash overuse, bold labels that restate their line, and generic conclusions.
- When maintaining bilingual docs (e.g., `README.md` and `README_zh.md`), preserve structural parity, accurate technical terms, and natural phrasing in each language.

## 4. Verify Facts Against Reality (`prove-it-works`)

- Check every referenced file path, CLI flag, command, badge count, and directory tree against the current repository before finishing.
- When `docs/` conflicts with `specs/` or code, align `docs/` to match real behavior or log `rc finding` if code/specs must change.
