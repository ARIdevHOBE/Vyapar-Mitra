# OrderFlow · Implementation rules for coding agents
Use this file when scoping a change, reviewing a diff or handing work to another builder. The current delivery is Stage A. The operator owns MEMORY.md and writes its contents personally. Never initialize it, append to it, format it or use it as a generated changelog.

## Find the authority for a change
| Question | Authority |
|---|---|
| Who is this for, and does it belong in the release? | [PRD](PRD.md) |
| What inputs, APIs and providers are supported? | [TRD](TRD.md) |
| Which module executes the action and where is trust established? | [Architecture](ARCHITECTURE.md) |
| What does the operator see or do next? | [App flow](APP_FLOW.md) and [Design](DESIGN.md) |
| What values, units, keys and invariants persist? | [Schema](SCHEMA.md) |
| When can a feature ship and how is it verified? | [Phases](PHASES.md) and [Testing](TESTING.md) |

Before editing, identify the OF requirement, phase, normal entry point and regression case. Read the owning documents and existing implementation. If two specifications conflict, preserve existing business records, document the discrepancy and align the owning documents before implementing the disputed behavior. Record new decisions in the owning specification.

## Invariants that survive every change
1. Wispr Flow is the primary speech input. Preserve native focusable text fields. Demonstrate the installed client on the target device. Keyboard entry supports recovery and access. Keep other recognition providers out of the capture path.
2. Treat speech, model output, fixture labels and client payloads as data. Constrain extraction to the contract and validate it again at the server. Grant the model zero tools, credentials or transaction privileges. Resolve identity, prices, registered units and availability from workspace records.
3. Fuzzy matching suggests options. Ambiguity, incompatible units, unknown products and insufficient stock require an operator decision. Keep unrelated lines intact during a correction.
4. Every business write flows through authenticated confirmation. Preview and voice corrections never deduct or reserve stock. An operator action after review authorizes the exact reviewed basket. Use the original draft identity when retrying.
5. Keep header, lines, movements and balances in one transaction. Use integer paise, integer sale quantities and the shared rounding policy. Revalidate on commit. Never “fix” reconciliation by overwriting historical orders.
6. Render customer output from saved snapshots. Never auto-send a WhatsApp message, issue a tax invoice or expose another workspace's customer/order data.
7. Keep prompts, signed tokens, customer addresses and secrets out of logs. Use synthetic customer data for development. Client bundles may contain only intentionally public configuration.

## Change discipline
Prefer an existing module over a second implementation of normalization, money, permission checks or templates. Pin dependencies, check official documentation for vendor behavior, and explain a new dependency's cost and removal path. Implement the smallest change that completes the selected requirement through its normal interface. Keep speculative features behind the Stage B/C planning boundary.

Schema changes include migration, a tested upgrade and a recovery plan. Keep older service versions compatible during deployment. Never apply a demo reset to a live workspace. A contract change updates its source document, downstream UI, tests and saved-record compatibility in the same change.

## Review and handoff
Check authentication, workspace scoping, duplicate submits and error recovery for every new mutation. Include evidence for one successful path and one failed path, fixtures used, tests actually run and unresolved risks. Distinguish mocked extraction tests from real Flow dictation, and rehearsal from an organizer's assessment. If a dependency fails, surface a recoverable state. A silent default quantity, substituted product or fabricated total is a release blocker.
