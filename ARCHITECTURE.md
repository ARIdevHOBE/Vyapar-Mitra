# OrderFlow · System architecture
One modular monolith owns the order lifecycle. Separate text interpretation from the transaction that changes inventory. Stage A runs online, in one workspace per signed-in operator, with one stock balance per SKU.

~~~mermaid
flowchart LR
  Voice[Operator speaks] --> Flow[Installed Wispr Flow]
  Flow -->|inserts editable text| UI[Browser order form]
  UI -->|submitted text| API[Next.js handlers]
  API -->|key valid| Gemini[Gemini primary provider]
  API -->|no key / fallback| Local[Local Intelligent Engine]
  Gemini -.->|timeout / auth / 429 / network| Local
  Gemini --> Resolve[Resolver and preview]
  Local --> Resolve
  Resolve --> DB[(PostgreSQL)]
  UI -->|explicit confirmation| Commit[Confirmation service]
  Commit --> DB
  DB -->|saved snapshots| Output[History and print view]
  Auth[Supabase Auth or Local Demo Operator] -->|verified identity| API
~~~

## Ownership and trust
| Boundary | Owns | Contract |
|---|---|---|
| Capture | OS microphone permission, Flow account and its language settings | Browser consumes editable text. Text insertion alone cannot identify its origin. |
| Web UI | Draft UUID, original utterance, selected row, proposed values and transient token | New edits immediately invalidate prior preview in the UI. Ignore out-of-order extraction responses using a per-tab revision. |
| HTTP layer | Verified Auth user, origin, bounded inputs and request ID | Resolve membership server-side. Never trust a workspace or price supplied by a browser. |
| Order Intelligence Engine | Validated mentions, unit normalization, candidate ranking and clarification | `extractOrderWithFallback` prioritizes Gemini when a non-placeholder key is configured, and falls back deterministically to the local engine (`normalizer.ts`, `similarity.ts`, `dealer-resolver.ts`, `product-resolver.ts`, `extractor-engine.ts`) using only active workspace DB records when keys are absent or Gemini fails. Excludes prices/credentials from LLM prompts. |
| Preview service | Current customer and catalogue resolution, quote, issues, signing | Share pricing/validation routines with confirmation. MAC-sign a versioned canonical payload. Send over TLS and set private responses to no-store. |
| Confirmation service | Single database transaction, reviewed digest comparison and movement ledger | Only path for creating orders and deducting stock. Has no model dependency. |
| Presentation | Detail, print and copy from stored order snapshots | Reopening a document uses historical prices even after catalogue changes. |

## Confirmation sequence
1. Verify session, signature, token format and actor/workspace binding. Apply the same membership check to retries. Each token includes the reviewed quantities, SKU and customer snapshots, delivery terms, price, discount, total and draft UUID. Digest excludes transient fields such as expiry and request ID.
2. Begin a database transaction. Acquire a transaction-scoped advisory lock keyed by workspace and draft UUID. Look for an existing order with that draft ID. Matching digest returns its ID even if the original preview has since expired. A different digest returns conflict with a link to the existing order.
3. For a new order, validate expiry. Lock customer, product and stock records in a fixed table order and sorted SKU ID order within each table. Revalidate membership, active flags, quantity, unit, delivery, price, discount and sufficient on-hand stock against locked records. Recompute the reviewed digest. A changed reviewed term requires a new preview. A different available balance that still covers the order can proceed.
4. Insert the order header, lines and one negative stock movement per SKU. Decrement each balance under its lock. Commit all writes together. Any failure rolls back all writes. Database uniqueness independently prevents duplicate orders.
5. Return saved ID only after commit. If the response is lost, resend the original confirm request or recover the order from history. A print or clipboard failure affects only presentation. A committed sale cannot be undone by abandoning the browser.

## Deployment and operations
Use one Render web service with a small bounded PostgreSQL pool via Supabase's managed connection endpoint. Keep migration credentials in the deploy job and use a dedicated restricted runtime role. Run identity checks server-side using Supabase Auth; sign-in uses pre-created accounts with secure session cookies. Give each environment its own database, signing secret, Auth config and server-only Gemini key. Keep the current signing key until all outstanding tokens issued with it have expired, or deliberately expire reviews on emergency rotation.

Each database operation runs inside a transaction with a transaction-local verified actor ID. RLS policies derive workspace membership from that ID. Do not reuse session-level settings across pooled requests. Keep business tables outside exposed Data API schemas. Reject direct browser writes. Use seed data only in demo/test. Separate schema-owner and runtime credentials. [Supabase row security](https://supabase.com/docs/guides/database/postgres/row-level-security) · [PostgreSQL locks](https://www.postgresql.org/docs/current/explicit-locking.html)

**Health and recovery.** Liveness checks process health. Readiness checks a short database read and migration version. Monitor authentication failures, extraction timeout rate, preview conflicts, commit latency and pool saturation. If extraction is down, manual correction remains available. If storage is down, preserve tab state and pause confirmation. On a bad deployment roll back the service to a schema-compatible release. Reconcile balances against opening stock plus movements before reopening writes after recovery.

**Growth triggers.** Index workspace catalogue and order history first. If measured lookup latency misses its budget, examine query plans before adding search infrastructure. Add a background worker only when a later external action such as sending a message needs durable retries. Extend stock keys with warehouse identity before accepting multi-location orders. See [schema](SCHEMA.md), [interfaces](TRD.md) and [verification](TESTING.md).
