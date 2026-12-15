---
name: rc-web-audit
description: "Optional frontend specialist audit covering Core Web Vitals performance optimization, WCAG 2.2 AA accessibility conformance, and real browser verification via Chrome DevTools before shipping UI changes."
version: "0.1.0"
category: supporting
---

# rc-web-audit — Frontend Performance, Accessibility & Browser Audit

Run targeted Web engineering L2 checks for changes touching user-facing UI, layouts, bundles, or client-side rendering.

## When to Invoke
- During `rc-apply` (L2 verification) or `rc-review` whenever a change modifies frontend pages, components, styles, or client-side data fetching.
- Skip for pure backend, database, AI inference, or K8s infrastructure changes.

## Audit Axes

### 1. Real Browser Verification (L2)
- Open the running application in a real browser (Chrome DevTools / Playwright / browser automation).
- Verify zero console errors, zero uncaught promise rejections, zero failed network requests (`4xx`/`5xx`), and clean responsive behavior across desktop and mobile viewports.

### 2. Web Performance (`/webperf` — Measure First)
- Measure before optimizing: capture real LCP, INP, CLS, bundle size delta, and network waterfall.
- Flag obvious regressions: render-blocking assets, unoptimized images, client-side request waterfalls, unnecessary re-renders, or oversized third-party chunks.
- Require before-and-after numbers for any performance fix (`explain-the-number`).

### 3. Accessibility (`/a11y` — WCAG 2.2 AA)
- Run automated smoke checks (e.g., axe-core / Lighthouse) **and** verify what automation misses:
  - Full keyboard-only navigation (Tab order, Enter/Space activation, Escape dismissal, focus traps in modals).
  - Visible focus indicators and ≥ 4.5:1 text contrast (≥ 3:1 large text/UI components).
  - Semantic landmarks, form `<label>` associations, meaningful alt text, and live-region announcements for async errors/toasts.

## Output
- Report exact measured metrics, browser check results, and concrete file/line remediations. Mark manual keyboard/screen-reader checks as L3 if not executed locally.
