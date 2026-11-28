# OrderFlow · Verification and release gates
This is an implementation test plan. The pass conditions are proposed gates. Record observed results, fixture version, device, model ID and build revision during the build. Use the synthetic records in [Schema](SCHEMA.md). Keep two independent workspaces and freeze time to 28 Nov 2026 09:00 Asia/Kolkata for the golden journey.

## Requirement coverage
| Requirement | Layer / procedure | Pass condition |
|---|---|---|
| OF-01 | Manual, Windows Chrome with actual Flow installed. Focus field, dictate, inspect, review. Repeat using the correction field. | Inserted text is visible, editable and submitted only by operator action. Screen capture shows real Flow use. |
| OF-02 | Extract English “two bottles”, Hindi “तीन पैक नीम साबुन” and Hinglish “pachaas packet”. Compare normalized quantities to annotated fixtures. | Respectively 2, 3 and 50 with compatible sale units. Preserve unknown mentions and scopes. No invented SKU, amount or customer. |
| OF-03 | Submit “Coke 750”; select classic. Amend one row by voice. Test Gupta Stores with two localities and a fuzzy typo. | Show candidates with distinguishing labels. Exact unique alias resolves. No fuzzy auto-selection. Other lines survive edits. |
| OF-04 | Two classic bottles and three neem soap packs, usual discount, tomorrow before 10 AM. Repeat with insufficient stock, unknown unit and missing delivery address. | ₹170.00 gross, ₹8.50 discount, ₹161.50 total, 29 Nov at reviewed destination. Every invalid basket is blocked. |
| OF-05 | Confirm the fixture, simulate lost response, retry with same token. | One order, two lines, two movements, classic 28, soap 47. Identical reference on replay. |
| OF-06 | Change catalogue price after saving. Reopen history, print and copy twice, deny clipboard permission once. | Original receipt amounts persist. Printable summary and selectable text available. No extra stock movement or outbound send. |
| OF-07 | Empty workspace then one confirmed order. Search catalogue and customers, cross local midnight. | Count uses local day; recent and search lists stay in workspace. |
| OF-08 / OF-09 | Scope review before demo | Optional hints show real example vocabulary if included. Deferred actions expose no active controls. |

## Automated checks
**Unit, Vitest.** Exercise NFKC digits, mixed scripts, whitespace, SKU variant sizes, ambiguous “kal”, duplicate SKU, unknown unit, zero/negative/fractional quantity, 9999/10000 quantity boundary, 20/21 lines, and 2000/2001 characters. Verify a 1-paise line at 5000 bps rounds the discount to 1 paise. A customer with no stored discount yields zero. Requests for a different rate block. Preserve a before-time constraint and check future dates across month/year rollover.

**Extraction contract.** Replay fixture responses with extra fields, numeric values without supporting text, unsupported intent, missing product, multiple possible target rows, timeout and invalid JSON. Each fails to a recoverable issue or retry. The model gets no transaction tools. A customer note asking for a free order remains inert text. Log capture must contain only metadata. Live provider smoke tests use synthetic inputs and are reported separately from mock tests.

**Database integration, real PostgreSQL.** Use separate transactions/connections with a barrier so concurrent confirmations actually overlap.

| Case | Setup and expected invariant |
|---|---|
| Last stock | Two independent drafts each request 8 against 12 ZERO750. Exactly one succeeds. Remaining 4 and one movement. |
| Same draft, same content | Submit simultaneously from two tabs. Both receive the same ID, with statuses 201 and 200. |
| Same draft, changed content | Re-preview different quantity under same UUID after a commit. Conflict, original snapshot intact. |
| Stale terms | Change catalogue price, usual discount, customer active flag or availability to below request between preview and commit. Return conflict and require review. |
| Failure partway through | In test transaction force a constraint failure after header insertion. Header, lines, movements and balances revert together. |
| Expiry and response loss | Expired fresh token yields 410. An expired token for an already committed matching digest can recover the saved ID for its authorized actor. |
| Tenant boundaries | Test list, search, direct detail, foreign customer/product IDs, preview and replay from second account. No disclosure, foreign row link or stock change. |
| Connection pool reuse | Use the same connection successively for A, B and missing actor. Transaction-local identity clears. Queries see only permitted rows. |
| Reconciliation | For each workspace/product recompute opening stock plus all movements. Verify every saved line has a matching negative movement and every header equals its line sums. |

**Browser, Playwright.** Automate sign-in, typed equivalent of the golden flow, row corrections, unavailable confirm, expired login, reload of saved order, keyboard-only navigation, server conflict and timeout recovery. Race two extraction requests and resolve the older one last. The latest edit must survive. Check A4 print preview and 320 px layout manually. Automated text insertion covers the UI contract only.

## Language and usability evaluation
Build 30 annotated orders, ten each in English, Hindi and Hinglish, balanced across exact matches, ambiguities, negatives and delivery instructions. Hold out at least half from alias/threshold tuning. Two speakers dictate each held-out order on the target device. Save consented synthetic expected/actual text separately from final resolved fields. Distinguish transcription, extraction, matching and operator correction errors. Report denominators per language for exact quantity/unit accuracy, candidate recall at three, unsafe auto-resolutions, median corrections and total completion time. A small demo corpus supports only a scoped demonstration.

## Security, operations and go/no-go
Verify rejected unauthenticated calls, missing/foreign origin on cookie-authenticated mutations, altered or wrong-actor tokens, quota limits, expired sessions and safe rendering of literal markup in customer fields. Inspect browser assets for private keys and response caching for private orders. Rehearse model outage and lost connectivity after confirmation. Run a 20-line fixture through warm service 30 times; record p50/p95 from submit to rendered preview, extraction latency separately and model cost per confirmed order. Compare against [technical budgets](TRD.md).

**Ship the demo** only with one real live Flow journey, passing OF-01 through OF-06, zero wrong automatic resolutions on the held-out set, zero cross-tenant disclosures, zero partial commits and zero duplicate deductions. Record any missed latency target and its measured impact. Stop the demo release on stock, identity or monetary integrity failure. Check keyboard focus and Hindi glyphs before recording. Record organizer acceptance separately from engineering sign-off. [Build sequence](PHASES.md).
