---
name: rc-overlay-guide
description: "Blueprint for authoring and maintaining repo-local L2/L3 domain verification skills such as k8s-verify or inference-smoke-test inside a company repository without leaking proprietary details into rc-flow."
version: "0.1.0"
category: supporting
---

# rc-overlay-guide — Authoring Repo-Local Verification Overlays

Keep `rc-flow` 100% generic and IP-free by placing environment-specific L2/L3 verification SOPs inside each target repository's `.agents/skills/` directory.

## Separation of Concerns
- **`rc-flow` (shared/personal repo)**: Generic methodology, CLI, and reusable engineering skills. Zero internal cluster names, private URLs, proprietary schemas, or secrets.
- **Target Repo (`.agents/skills/<overlay>/SKILL.md`)**: Thin, concrete verification procedures tailored to that repo's real infrastructure (e.g., `k8s-verify`, `inference-smoke-test`, `db-migration-check`, `hardware-hil-check`).

## How to Author a Repo-Local Verification Skill

1. **Drive the Real System (`prove-it-works`)**
   - Specify exact read/verify commands against the real runtime (e.g., `kubectl rollout status`, `kubectl logs`, `helm diff`, health endpoint `curl`, real inference payload test).
   - Never rely on mocked services for an L2 overlay skill.

2. **Fail Closed & Name the Evidence**
   - Define exact pass/fail predicates (HTTP status, JSON schema assertion, latency ceiling, zero `CrashLoopBackOff`/`OOMKilled` events).
   - Require the agent to paste actual command outputs into its verification summary.

3. **Respect Safety Boundaries**
   - Restrict default verification to dev/staging/ephemeral namespaces.
   - Explicitly prohibit destructive production mutations without operator approval.

4. **Keep Overlays Honest (Periodic Maintenance)**
   - Whenever infrastructure, namespaces, endpoints, or inference contracts change, re-run the overlay skill against the live environment and update broken commands immediately.
   - Reference the overlay skill by name in the repo's `AGENTS.md` under `## L2/L3 Verification Overlays` so `rc-apply` and `rc-review` discover it automatically.

See `templates/project-overlay/k8s-verify.example.md` for a ready-to-adapt starting template.
