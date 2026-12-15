---
name: k8s-verify
description: "Repo-local L2 verification skill: verify Kubernetes rollout status, pod health, recent logs, and smoke endpoints in the dev/staging cluster before declaring a change complete."
version: "0.1.0"
---

# k8s-verify — Repo-Local Kubernetes L2 Verification (Example Overlay)

> Adapt this template inside your company repository's `.agents/skills/k8s-verify/SKILL.md`.
> Keep cluster names, namespaces, and internal URLs strictly inside the company repo—never commit them to `rc-flow`.

## Safety Boundary
- Default namespace: `<YOUR_DEV_OR_STAGING_NAMESPACE>` (NEVER mutate production clusters).
- Read-only verification commands only unless an explicit deployment step was approved.

## Verification Checklist (Paste Real Output)

1. **Manifest / Helm Diff Check**
   ```bash
   helm diff upgrade <release> ./charts/<service> -n <namespace> -f values-dev.yaml
   ```
   Confirm resource limits, probes, and zero unintended secret/PVC deletions.

2. **Rollout & Pod Health**
   ```bash
   kubectl rollout status deployment/<service> -n <namespace> --timeout=120s
   kubectl get pods -n <namespace> -l app=<service>
   ```
   Fail condition: Any pod in `CrashLoopBackOff`, `OOMKilled`, `ImagePullBackOff`, or restart count increasing.

3. **Recent Logs & Error Scan**
   ```bash
   kubectl logs -n <namespace> -l app=<service> --tail=100
   ```
   Fail condition: Unhandled exceptions, schema/migration errors, or startup warnings indicating broken config.

4. **Live Smoke Probe**
   Run your service health/integration endpoint test against the cluster ingress or port-forward and confirm expected HTTP status & payload schema.
