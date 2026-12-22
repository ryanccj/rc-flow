---
name: inference-smoke-test
description: "Repo-local L2 verification skill: verify live AI inference engine payload schema, deterministic error handling, and P95 latency ceiling against a fixed golden dataset."
version: "0.1.0"
---

# inference-smoke-test — Repo-Local AI Inference L2 Verification (Example Overlay)

> Adapt this template inside your company repository's `.agents/skills/inference-smoke-test/SKILL.md`.

## Verification Checklist (Paste Real Output)

1. **Contract & Schema Check**
   - Send golden test payloads (valid prompt, empty/malformed prompt, max-context boundary) to the dev/staging inference endpoint.
   - Assert response JSON conforms strictly to the versioned API schema and error codes.

2. **Latency & Resource Sanity (`explain-the-number`)**
   - Run the fixed smoke benchmark (warm-up + `N` timed requests) and record P50/P95 latency, throughput, and GPU/VRAM utilization.
   - Fail condition: P95 regresses beyond threshold, timeout errors occur, or output quality diverges from golden expectations.

3. **Rolling Compatibility**
   - If the change alters request/response fields, verify previous-version client payloads still succeed without 5xx errors during rolling deployment.
