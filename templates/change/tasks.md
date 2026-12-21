# Tasks: {{changeId}}

> Vertical-Slice Mode: Complete each slice with its own verification green before starting the next.

## 1. Slice 1 — Core Changes & L1 Verification

- [ ] 1.1 [L1] Add/update L1 tests citing `# Covers: <SPEC-ID>` for affected behavior
- [ ] 1.2 [L1] Implement scoped changes and verify L1 test suite passes

## 2. Slice 2 — Environment Verification

- [ ] 2.1 [L2] Run integration / E2E / K8s verification checks (or mark N/A with rationale)
- [ ] 2.2 [L3] Complete hardware / manual verification checks (or mark N/A)

## 3. Final Verification

- [ ] 3.1 [L1] Run `rc lint --change {{changeId}}` with zero errors
