---
name: rc-frontend
description: "Frontend UI L2 browser verification (agent-browser, Chrome DevTools, Playwright), Core Web Vitals performance audit, and WCAG 2.2 AA accessibility checks for user-facing web changes."
version: "0.1.0"
category: supporting
---

# rc-frontend — Frontend Browser Verification, WebPerf & Accessibility

Run targeted L2 browser checks for user-facing UI, layout, routing, style, bundle, or client-rendering changes. Skip pure backend/DB/infra/inference changes.

- **`rc-apply` (L2)**: Run directly during implementation to catch runtime, layout, and responsive defects early.
- **`rc-review`**: Verify reported L2 evidence first; only re-run when evidence is missing or high-risk UI changed.

## Scope Tiers

- **Lightweight Smoke** *(small UI, style, or component edits)*:
  1. Exercise the modified UI path in a real browser across desktop and mobile viewports.
  2. Verify zero console errors, uncaught exceptions, and failed network requests (`4xx`/`5xx`), then close the session.
- **Full Audit** *(new pages, layout/routing changes, major components, or pre-release)*:
  - Run **Lightweight Smoke**, plus:
  - **WebPerf / CWV (`explain-the-number`)**: Measure real LCP, INP, CLS, trace/waterfall, and bundle delta; require before/after numbers for any perf fix.
  - **WCAG 2.2 AA**: Run automated scans (`axe-core` / Lighthouse) **and** check what automation misses (keyboard-only navigation/focus traps, visible focus, contrast, landmarks/labels/live regions).

## Tool Selection (Task-Based & Fail-Closed)

Route by task rather than forcing one backend—load each tool's own skill/docs instead of memorizing flags:

- **`agent-browser`** *(default for everyday dev & Lightweight Smoke)*: Ad-hoc UI flows, visual diffs, network mocks, offline `axe-core`, quick `vitals`, and React re-render checks. Run `agent-browser skills get core` first, isolate with `--session`, and always `close` on exit.
- **Chrome DevTools for agents** *(Full Audit & deep diagnostics)*: CWV trace insights, CPU/network throttling, heap snapshots, source-mapped logpoints, Lighthouse (SEO/Best Practices/a11y), extension debugging, or attaching to an authenticated local Chrome session.
- **Playwright** *(durable Spec E2E & cross-browser)*: `# Covers:` CI regression suites and Chromium/Firefox/WebKit checks.
- **Fallback & Fail-Closed**: If the best-fit tool is unavailable, fall back to another installed real-browser tool and list unexecuted checks. If none is available, report `BLOCKED / L3 manual`—**NEVER** claim L2 passed from static reading or unit mocks.

## Output
- Report tool used, scope tier, console/network/viewport results, measured CWV/bundle/a11y metrics, and concrete file/line fixes; mark unexecuted checks as **L3**.
