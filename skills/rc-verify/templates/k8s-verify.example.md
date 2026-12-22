---
name: k8s-verify
description: "Repo-local L2 verification skill: verify Kubernetes rollout status, pod health, recent logs, and smoke endpoints in the dev/staging cluster before declaring a change complete."
version: "0.1.0"
---

# k8s-verify — Repo-Local Kubernetes L2 Verification (Example Overlay)

> Adapt this template inside your company repository's `.agents/skills/k8s-verify/SKILL.md`.
> Keep cluster names, namespaces, and internal URLs strictly inside the company repo—never commit them to `rc-flow`.

## Safety Boundary
- Require an explicit target namespace via env var (e.g., `K8S_NS=<YOUR_DEV_OR_STAGING_NAMESPACE>`)—never rely on the kubeconfig default namespace, which may point to another project.
- Reject production-like namespace patterns (e.g., `*prod*` or your org's prod conventions) before running any command, and NEVER mutate production clusters.
- Read-only verification commands only unless an explicit deployment step was approved.

## Verification Checklist (Paste Real Output)

1. **Namespace-Scoped Preflight Check**
   ```bash
   : "${K8S_NS:?Set K8S_NS to a dev/staging namespace}"
   case "$K8S_NS" in *prod*) echo "Refusing prod namespace: $K8S_NS" >&2; exit 1 ;; esac
   kubectl -n "$K8S_NS" auth can-i get deployments && kubectl -n "$K8S_NS" auth can-i get pods
   ```
   Prefer namespace-scoped `auth can-i` over cluster-scoped `kubectl get ns` (which often returns `Forbidden` under least-privilege RBAC). Fail closed (`BLOCKED`) if prerequisites or permissions are missing.

2. **Manifest / Helm Diff Check**
   ```bash
   helm diff upgrade <release> ./charts/<service> -n "$K8S_NS" -f values-dev.yaml
   ```
   Confirm resource limits, probes, and zero unintended secret/PVC deletions.

3. **Rollout & Pod Health**
   ```bash
   kubectl rollout status deployment/<service> -n "$K8S_NS" --timeout=120s
   kubectl get pods -n "$K8S_NS" -l app=<service>
   ```
   Fail condition: Any pod in `CrashLoopBackOff`, `OOMKilled`, `ImagePullBackOff`, or restart count increasing.

4. **Recent Logs & Error Scan**
   ```bash
   kubectl logs -n "$K8S_NS" -l app=<service> --tail=100
   ```
   Fail condition: Unhandled exceptions, schema/migration errors, or startup warnings indicating broken config.

5. **Live Smoke Probe**
   Run your service health/integration endpoint test against the cluster ingress or port-forward and confirm expected HTTP status & payload schema.
