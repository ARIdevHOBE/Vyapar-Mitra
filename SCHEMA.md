# OrderFlow · Data model and transaction invariants
PostgreSQL is authoritative for identity mappings, master data, prices, on-hand stock and confirmed orders. The tab owns an unconfirmed draft. A signed preview expires after 10 minutes. Raw dictation is transient. Persistent orders contain reviewed business fields only.

## Physical model
Use UUID primary identifiers, timestamptz for instants and Asia/Kolkata for interpreting delivery dates. Each tenant entity has a non-null workspace_id and a unique (workspace_id, id) where referenced. All cross-entity references include workspace_id. Use restrictive deletes on referenced master data. All fields required unless marked optional.

| Table | Columns and constraints beyond workspace scope |
|---|---|
| workspaces | id PK, name, timezone fixed Asia/Kolkata, currency fixed INR |
| members | user_id references auth.users, workspace_id references workspaces, composite primary key. Unique user_id in Stage A. Seed one operator per workspace. |
| customers | id, name, name_key, locality, default_address optional, discount_bps integer 0–10000 default 0, active boolean. Names can collide. |
| products | id, sku, name, name_key, variant_label, sell_unit, unit_price_paise bigint ≥0, active. Unique workspace/sku. One pack size and selling unit per SKU. |
| product_aliases | product_id, alias_key. Primary key workspace/product/alias. Permit one alias to refer to multiple variants. |
| stock | product_id, opening_qty, on_hand. Primary key workspace/product. Both nonnegative integers. Missing balance blocks sale. |
| orders | id, draft_id, reviewed_digest, created_by, created_at, customer_id, customer_name, customer_locality, delivery_date optional, time_instruction optional, delivery_address optional, notes optional, discount_bps, gross_paise, discount_paise, total_paise. Unique workspace/draft_id. Human-facing reference is full order UUID. |
| order_lines | id, order_id, position, product_id, sku, name, variant_label, sell_unit, quantity integer 1–9999, unit_price_paise, gross_paise, discount_paise, net_paise. Unique workspace/order/position and workspace/order/product. |
| stock_movements | id, order_line_id, product_id, delta integer <0, created_at. Unique workspace/order_line. Composite FK ties line and product to the same saved line. Actor and order trace through the line and order. |
| extraction_usage | workspace_id, user_id, bucket_start, bucket_kind (minute_actor or day_workspace), count. Workspace-day row uses a reserved non-user sentinel for user_id. Unique workspace/user/bucket_kind/bucket_start. Atomically check and increment both buckets before model invocation. |

Constrain (workspace_id, created_by) to membership and all money fields to nonnegative bigints. Add a unique (workspace_id, id, product_id) on order_lines for the movement FK. Enforce quantity limit, line position 1–20 and gross minus discount equals net in the database. Restrict order, line and movement runtime access to select/insert. Stock runtime updates apply only to on_hand. User sign-out or account retirement preserves historical references.

## Pricing, availability and audit
The customer master supplies the only authorized usual discount. With no discount request, apply zero. A request for usual with a zero rate displays ₹0 discount. For each line, gross equals quantity × unit price in paise. Discount equals floor((gross × basis points + 5000) / 10000). Net equals gross minus rounded discount. Sum the rounded line amounts for header totals. Use exact integer arithmetic throughout, send money as base-10 integer strings in JSON, and format as INR only in presentation. Cap unit price at 100,000,000 paise for Stage A. Saved prices are snapshots. Do not recompute from current products on read.

Sales reduce on-hand immediately at confirmation. Preview does not hold stock. Every successful order has 1–20 distinct lines and exactly one movement per line with delta equal to minus quantity. Validate counts, aggregates and deltas in the single writer transaction. Reconciliation per product equals opening_qty + sum(delta) = on_hand. A transaction rollback restores the original balance automatically. Stage B cancellation requires a new compensating movement and a separately authorized status transition. Never edit the historical deduction.

## Lookup and isolation
Index workspace/name_key for customers and products, workspace/alias_key for exact matching, and a trigram index on normalized product names for suggestions. Filter by workspace and active before ranking. Index orders on workspace/created_at DESC/id DESC for cursor pagination. Index movement workspace/product_id for reconciliation. Unique workspace/draft_id is the final replay barrier. See [lock order and replay](ARCHITECTURE.md).

Use RLS on every workspace-scoped table and apply separate select/insert/update policies to the runtime role with matching write checks. Membership lookup reads only rows for the transaction-local authenticated actor; keep its policy independent of the other table policies to avoid recursion. An unset actor yields no accessible rows. The runtime role neither owns tables nor bypasses RLS. The operator may read workspace business records and confirm via the server. Seeding and catalogue maintenance are admin operations outside the demo UI.

## Fixture and lifecycle
| Synthetic record | Value |
|---|---|
| Customer | Sharma Traders, Park Road, delivery at 14 Park Road, usual discount 500 bps |
| Customers for ambiguity | Gupta Stores, East Market and Gupta Stores, West Market |
| COLA750 | Classic Cola 750 ml, bottle, 4,000 paise, opening 30 |
| ZERO750 | Zero Cola 750 ml, bottle, 4,500 paise, opening 12 |
| SOAP100 | Neem Soap 100 g, pack, 3,000 paise, opening 50 |
| Aliases | “Coke 750” maps to both colas. “classic 750” maps only to COLA750. “neem sabun” maps only to SOAP100. |

An order for two COLA750 and three SOAP100 with usual discount has gross 17,000, discount 850 and total 16,150 paise. Balances become 28 and 47. Use this as the golden receipt. A second workspace contains independently keyed copies for isolation tests.

Migrations are ordered and versioned. Apply on a clean database, seed opening balances once, then exercise an upgrade from the last rehearsal snapshot. Reset synthetic data only in a dedicated demo environment. Discard text and preview tokens on tab close or sign-out. Remove usage counters older than two days through daily maintenance. Keep confirmed records for the demo period, then delete the isolated demo project under operator control. Define retention, backups and restore ownership before a real pilot.
