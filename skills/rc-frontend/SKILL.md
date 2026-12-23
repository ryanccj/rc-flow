---
name: rc-frontend
description: "Frontend UI L2 browser verification (agent-browser, Chrome DevTools, Playwright), Core Web Vitals performance audit, and WCAG 2.2 AA accessibility checks for user-facing web changes."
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

## Browser Tooling Selection (Task-Based Routing & Fail-Closed)

Pick the tool that fits the verification task instead of forcing one backend:

- **`agent-browser`** *(default for everyday dev, Lightweight Smoke, UI QA, visual diff, mocks, React)*: When on `PATH` or installed, load `agent-browser skills get core` (add `dogfood` for exploratory QA). Use isolated `--session` with `@eN` `snapshot -i`, `console`, `errors`, `network requests`/`route`, `set viewport`/`device`, `press Tab`, `a11y` (embedded `axe-core`), `vitals`, `diff screenshot --baseline`, and `react renders` (`--enable react-devtools`). Always run `agent-browser close` on exit.
- **Chrome DevTools for agents** (`chrome-devtools-mcp` / `chrome-devtools` CLI) *(Full Audit & deep diagnostics)*: Use for `performance_start_trace`/`performance_analyze_insight` (CWV root cause + CrUX), CPU/network throttling (`emulate`), heap snapshots (`take_memory_snapshot`/`compare_heapsnapshots`), source-mapped stack traces & `set_logpoints`, `lighthouse_audit` (SEO/Best Practices/a11y), extension debugging, or attaching to an authenticated local Chrome session.
- **Playwright** *(durable Spec E2E regression & cross-browser)*: Use `npx playwright test` (or `@playwright/cli` / `@playwright/mcp`) for `# Covers:` E2E suites, CI regression tests, and Chromium/Firefox/WebKit checks.
- **Fallback & Fail-Closed**: If the best-fit tool is unavailable, fall back to another installed real-browser tool and list any unexecuted checks explicitly. If none is available, report `BLOCKED / L3 manual`—**NEVER** claim L2 passed from static reading or unit mocks.

## Complementary Tools
- **Build bundle analyzers** for exact chunk size deltas; standalone **Lighthouse** / **`axe-core`** CLI only when not covered by Chrome DevTools (`lighthouse_audit`) or `agent-browser` (`a11y`).

## Output
- Report the browser tool used, scope tier (`Lightweight Smoke` or `Full Audit`), observed console/exception/network/viewport results, measured CWV/bundle/a11y metrics, and concrete file/line remediations.
- Mark unexecuted manual keyboard/screen-reader checks—or unavailable browser checks—explicitly as **L3**.
