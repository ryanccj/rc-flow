---
name: rc-debug
description: "Systematic root-cause debugging and hypothesis-falsification loop for failing tests, broken builds, distributed service errors, Kubernetes pod crashes, and unexpected runtime regressions."
version: "0.1.0"
category: supporting
---

# rc-debug — Systematic Root-Cause Debugging

Isolate the true root cause through falsifiable hypotheses before touching production code.

## Iron Law
- **No blind patching**: Never edit production code based on a guess. Every code edit requires a verified root cause or an explicit diagnostic probe.
- **Attack the premise**: If two consecutive fixes sharing the same assumption fail the same check, stop immediately—write down the shared premise and test that premise directly.

## 4-Phase Investigation Loop

### Phase 1: Reproduce & Capture Real Evidence
1. Capture the exact failing command, stack trace, exit code, logs (or K8s pod events/container logs), and minimal input that triggers the fault.
2. Separate symptoms from the first point of divergence in the call chain (Frontend → API → Worker → DB → AI Inference → K8s networking/config).

### Phase 2: Formulate Falsifiable Hypotheses
1. List 2–3 plausible root causes ranked by likelihood and blast radius.
2. For the top hypothesis, design the **cheapest experiment that would DISPROVE it** (read exact code path, inspect live state, run a minimal repro command, or check recent `git log` / diff).
3. Record each hypothesis result (`CONFIRMED` / `FALSIFIED` + observed evidence). Never repeat a falsified path.
4. **Scope gate**: If the fix fits **Fast-Track** (localized edit, no API/DB/schema change, no new/changed Spec ID), continue to Phase 3. Otherwise **stop here** (skip Phases 3–4 to avoid duplicating `rc-apply` Task 1.1) and hand off evidence, first divergence, impacted layers, and spec gap to `rc new bug <id> <slug>` → `rc-plan` (or `rc finding` if out of scope).

### Phase 3: Lock In a Failing Reproduction Test
1. Once the root cause is confirmed, write the smallest L1 (or L2 if integration-only) test in the project's existing test suite (citing `# Covers: <SPEC-ID>` when a domain spec exists) and **observe it FAIL for the exact root cause**.

### Phase 4: Minimal Root-Cause Fix & Ratchet
1. Fix the root cause cleanly—do not suppress errors, add arbitrary `sleep` retries, or swallow exceptions.
2. Re-run the reproduction test + full affected test suite to prove green.
3. Ask: *"Can a type constraint or lint rule prevent this bug class permanently?"* (`encode-lessons-in-structure`).
