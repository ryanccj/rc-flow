# quota: Specification

- **QUO-A1**: Concurrent deductions for the same tenant MUST be serialized atomically so remaining balance never goes negative and total approved deductions never exceed initial balance.
