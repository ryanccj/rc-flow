# Tasks: {{changeId}}

> Feature Mode: Implement one verifiable vertical slice at a time. Each slice lands its own tests green before starting the next.

## 1. Slice 1 — Core Contract & L1 TDD

- [ ] 1.1 [L1] Define types/interfaces and initial L1 unit tests citing `# Covers: <SPEC-ID>`
- [ ] 1.2 [L1] Implement core logic until L1 tests pass

## 2. Slice 2 — Integration & Environment Verification

- [ ] 2.1 [L2] Run integration / E2E / K8s verification checks against real environment (or mark N/A with rationale)
- [ ] 2.2 [L3] Complete hardware / manual verification checks (or mark N/A)

## 3. Final Verification

- [ ] 3.1 [L1] Run `rc lint --change {{changeId}}` with zero errors
