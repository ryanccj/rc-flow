---
name: rc-verify
description: "Blueprint for authoring and maintaining repo-local L2/L3 domain verification skills (such as k8s-verify or inference-smoke-test) inside a target repository without leaking proprietary infrastructure details into rc-flow."
version: "0.1.0"
category: supporting
---

# rc-verify — Authoring Repo-Local Verification Skills

Keep `rc-flow` 100% generic and IP-free by placing environment-specific L2/L3 verification SOPs inside each target repository's `.agents/skills/` directory.

## Separation of Concerns
- **`rc-flow` (shared/personal repo)**: Generic methodology, CLI, and reusable engineering skills. Zero internal cluster names, private URLs, proprietary schemas, or secrets.
- **Target Repo (`.agents/skills/<name>/SKILL.md`)**: Concrete verification procedures tailored to that repo's real infrastructure (e.g., `k8s-verify`, `inference-smoke-test`, `db-migration-check`, `hardware-hil-check`).

## How to Author a Repo-Local Verification Skill

1. **Start from a Bundled Template**
   - Copy and adapt `templates/k8s-verify.example.md` (Kubernetes rollouts, pod health, logs, smoke probes) or `templates/inference-smoke-test.example.md` (live AI inference contracts, latency ceilings, rolling compatibility) into `.agents/skills/<name>/SKILL.md`.

2. **Drive the Real System (`prove-it-works`)**
   - Specify exact read/verify commands against the live runtime (e.g., `kubectl rollout status`, `kubectl logs`, `helm diff`, health endpoint `curl`, real inference payload test).
   - Never rely on mocked services for an L2 verification skill.

3. **Fail Closed & Name the Evidence**
   - Define exact pass/fail predicates (HTTP status, JSON schema assertion, latency ceiling, zero `CrashLoopBackOff`/`OOMKilled` events).
   - Require the agent to paste actual command outputs into its verification summary.

4. **Respect Safety Boundaries**
   - Restrict default verification to dev/staging/ephemeral namespaces.
   - Explicitly prohibit destructive production mutations without operator approval.

5. **Wire Cross-Harness Links & Discovery**
   - Run `rc link`, `rc link --check`, and `rc eval` after creating a new repo-local verification skill so Claude Code receives its `.claude/skills/<name>` symlink (cleaning stale symlinks) and frontmatter, budget, and description collisions are verified.
   - Register the skill by name in the repo's `AGENTS.md` under `## L2/L3 Verification Overlays` so `rc-apply` and `rc-review` discover it automatically.

6. **Keep Verification Skills Honest (Periodic Maintenance)**
   - Whenever infrastructure, namespaces, endpoints, or inference contracts change, re-run the skill against the live environment and update broken commands immediately.
