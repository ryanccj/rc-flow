# Tasks: {{changeId}}

> Bugfix Mode: Task 1.1 MUST reproduce the bug with a failing test before touching production code.

## 1. Reproduce & Isolate

- [ ] 1.1 [L1] Reproduce issue {{issueRef}} with a failing test citing `# Covers: <SPEC-ID>`

## 2. Root-Cause Fix & Regression Guard

- [ ] 2.1 [L1] Fix root cause and confirm L1 test suite passes without weakening assertions
- [ ] 2.2 [L2] Verify integration / E2E / K8s behavior against real environment (or mark N/A with rationale)

## 3. Final Verification

- [ ] 3.1 [L1] Run `rc lint --change {{changeId}}` with zero errors
