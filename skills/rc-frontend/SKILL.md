---
name: rc-frontend
description: "Frontend UI L2 browser verification (agent-browser, Playwright, Chrome DevTools), Core Web Vitals performance audit, and WCAG 2.2 AA accessibility checks for user-facing web changes."
version: "0.1.0"
category: supporting
---

# rc-frontend — Frontend Browser Verification, WebPerf & Accessibility

Run targeted frontend L2 checks for changes touching user-facing UI, layouts, routing, styles, bundles, or client-side rendering.

## When to Invoke & Scope Tiers

### Stage Split
- **`rc-apply` (L2)**: Run directly during implementation to catch UI, runtime, and responsive defects early.
- **`rc-review`**: Verify reported L2 evidence first instead of re-running from scratch, unless evidence is missing or high-risk UI changed.
- **Skip**: Pure backend, database, Kubernetes, or AI inference changes with no client-facing surface.

### Scope Tiers
- **Lightweight Smoke** *(small UI, style, or component edits)*:
  1. Open the running application in a real browser and exercise the modified UI path.
  2. Verify zero console errors, zero uncaught exceptions, and zero failed network requests (`4xx`/`5xx`).
  3. Capture desktop and mobile viewport snapshots to confirm clean layout and responsive behavior.
  4. Close the browser session when done.
- **Full Audit** *(new pages, layout/routing changes, major components, or pre-release)*:
  - Run **Lightweight Smoke**, plus:
  - **WebPerf / CWV (`explain-the-number`)**: Capture real LCP, INP, CLS, performance trace/waterfall, and bundle size delta; flag render-blocking assets, request waterfalls, or oversized chunks; require before-and-after numbers for any performance fix.
  - **WCAG 2.2 AA Accessibility**: Run automated scans (`axe-core` / Lighthouse) **and** verify what automation misses:
    - Keyboard-only navigation (`Tab` order, `Enter`/`Space` activation, `Escape` dismissal, modal focus traps).
    - Visible focus indicators and >= 4.5:1 text contrast (>= 3:1 large text and UI components).
    - Semantic landmarks, `<label>` associations, meaningful alt text, and live-region announcements for async errors/toasts.

## Browser Tooling Precedence (Progressive Fallback & Fail-Closed)

1. **`agent-browser` (Preferred)** — when `agent-browser` is on `PATH` or the `agent-browser` skill is installed:
   - Load version-matched guidance first via `agent-browser skills get core` (add `agent-browser skills get dogfood` for exploratory UI QA / bug hunts); do not rely on memorized CLI flags.
   - Use an isolated `--session` with `@eN` accessibility-tree `snapshot -i`, `console`, `errors`, `network requests`, `set viewport`/`set device`, `press Tab`, and `trace` / `screenshot --annotate`.
   - Always run `agent-browser close` when finished to leave zero orphan browser processes.
2. **Existing Browser Automation** — fall back to repo-local Playwright, Chrome DevTools MCP, or another installed browser automation tool.
3. **Fail Closed** — if no real browser tool is available, report browser checks as `BLOCKED / L3 manual`. **NEVER** claim L2 passed from static code reading or unit mocks.

## Complementary Tools
- **Lighthouse**, **`axe-core`**, and **build bundle analyzers** complement `agent-browser` for standardized Core Web Vitals scores, contrast and WCAG rule scans, and exact bundle size deltas.

## Output
- Report the browser tool used, scope tier (`Lightweight Smoke` or `Full Audit`), observed console/exception/network/viewport results, measured CWV/bundle/a11y metrics, and concrete file/line remediations.
- Mark unexecuted manual keyboard/screen-reader checks—or unavailable browser checks—explicitly as **L3**.
