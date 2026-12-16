# Domain Registry

Keep shipped specifications organized into **10–20 cohesive domains**.
Each domain uses a unique uppercase capability code (**2–4 characters**) as the prefix for permanent Spec IDs:
- **`spec.md` requirements**: `<CODE>-<SectionLetter><Number>` (e.g., `CORE-A1`, `CORE-A2`).
- **`test.md` & `# Covers:` sub-test-items**: optional lowercase suffix `a/b/c` to split one requirement into multiple test cases (e.g., `CORE-A1a`, `CORE-A1b`), matched upward against `CORE-A1` by `rc lint`.

- Never renumber or delete retired Spec IDs; mark them `[REMOVED]`.
- When domain count exceeds 20, run the `rc-tidy` skill to consolidate.

| Code | Domain | Description |
| :--- | :--- | :--- |
| `CORE` | `core` | Core application logic and shared invariants |
