# Domain Registry

Keep shipped specifications organized into **10–20 cohesive domains**.
Each domain uses a unique uppercase capability code (**2–4 characters**) as the prefix for permanent Spec IDs (format: `<CODE>-<SectionLetter><Number>[lowercaseSub]`, e.g., `CORE-A1`, `CORE-A1b`).

- Never renumber or delete retired Spec IDs; mark them `[REMOVED]`.
- When domain count exceeds 20, run the `rc-tidy` skill to consolidate.

| Code | Domain | Description |
| :--- | :--- | :--- |
| `CORE` | `core` | Core application logic and shared invariants |
