# VyaparVaani · OrderFlow

**Speak an Order. Run a Business.**

VyaparVaani (OrderFlow) is a multilingual (English, Hindi, Hinglish), voice-first B2B order intake, review, and inventory-safe confirmation platform built for FMCG wholesalers and distributors using **Wispr Flow**.

An operator dictates a complete customer order into a native text field via the installed Wispr Flow desktop client. OrderFlow extracts structured mentions using **Gemini (primary when validly configured)** or the **deterministic Local Intelligent Engine** (zero-config default / automatic fallback on missing keys, auth/network errors, 429 rate limits, timeouts, or invalid responses), resolves them deterministically against workspace-scoped customers, SKUs, aliases, and live stock, surfaces ambiguities or shortages for operator review, and commits the verified basket inside a single atomic PostgreSQL transaction.

---

## Quick Start & Demo Guide for Judges

You can boot and test the complete **Vyapar Mitra (OrderFlow)** prototype locally in under 2 minutes with **no `.env` file, no Gemini API key, and no external database credentials**.

### 1. Prerequisites
- **Git**
- **Docker** and **Docker Compose**

### 2. Clone & Start with Docker Compose
```bash
git clone https://github.com/ARIdevHOBE/Vyapar-Mitra.git
cd Vyapar-Mitra
docker compose up --build
```

- **Application URL:** [http://localhost:3000](http://localhost:3000) (readiness probe: `GET /api/health`)
- **Zero-Config Confirmation:** No `.env` file, API keys, or external Supabase/PostgreSQL credentials are required.
- **Automatic Database Initialization & Demo Data:** On startup, `scripts/docker-init.mjs` waits for PostgreSQL 16 (`db`), creates the local auth stub (`db/local-dev-auth-setup.sql`), applies migrations `0001`–`0004` (enforcing row-level security via `orderflow_runtime`), and seeds **Bharat FMCG Wholesale (Demo)** (`operator.a@orderflow.local`) with 3 starter customers and **23 Kirana products**. The app opens directly in **Local Demo Mode** with no sign-in required.

> **Important Note for Demo Testing:** Voice instructions should include products available in the existing 23-product catalogue, using supported product names, aliases, quantities and selling units. Please refer to the **Catalogue** section (`/catalogue`) before placing an order. Products outside the catalogue cannot be resolved automatically and may require manual correction. New customer names, however, are supported through the dynamic customer creation feature.

### 3. How to Create an Order with Wispr Flow
1. Open [http://localhost:3000](http://localhost:3000) and click **Catalogue** (`/catalogue`) to review the 23 available products, selling units, prices, and live stock.
2. Click **New order** (`/orders/new`) and click inside the **Order instruction** text box (`Dictate with Wispr Flow or type the full order`).
3. Trigger your installed **Wispr Flow** shortcut, speak naturally in English, Hindi, or Hinglish, and release so Flow inserts your dictation into the editable field (you can also type or pick from **Example phrases**).
4. Click **Review order** to inspect the extracted customer, items, quantities, units, delivery terms, and totals.

### 4. Tested Sample Voice Instructions
- **English (variant ambiguity, usual discount & delivery):**
  > `"Sharma Traders, two bottles of Coke 750 and three packs of neem sabun. Usual discount. Deliver tomorrow before ten AM."`
- **English / Kirana Unit Conversion & Mismatch Resolution:**
  > `"Sharma Traders, 3 kg toor dal, 400 g haldi, 2 litres mustard oil and 3 kg chawal"`
- **Hindi (Devanagari):**
  > `"शर्मा ट्रेडर्स, तीन पैक नीम साबुन और दो बोतल क्लासिक 750।"`
- **Hinglish:**
  > `"Gupta Stores East Market, pachaas packet neem sabun, kal subah bhej dena."`
- **Unfamiliar Customer + Kirana Aliases:**
  > `"Anand Kirana, 2 packs maggi and 3 packs haldi"`

### 5. What to Test During Evaluation
- **Existing & Ambiguous Customers:**
  - `Sharma Traders` auto-selects with `5.00%` usual discount and default address `14 Park Road`.
  - `Gupta Stores` prompts you to choose between `East Market` and `West Market`.
- **Unfamiliar Customer & Dynamic Customer Creation:**
  - Enter `"Anand Kirana, 2 packs maggi and 3 packs haldi"` → the review screen surfaces **New customer “Anand Kirana”** with an **Add New Customer** button while preserving all item lines.
  - Click **Add New Customer** (name is pre-filled; required fields are marked with a red `*`), dictate or type **Locality / market**, optional **Default delivery address**, and optional **Usual discount %**, then save.
  - Exact (`name + locality`) duplicates are blocked and similar names ask for confirmation; once saved, the new customer and their delivery address are auto-selected and persisted to PostgreSQL (visible under **Customers** at `/customers` for future orders).
- **23-Product Kirana Catalogue & Multilingual Matching:**
  - Retains the 3 core items (`COLA750`, `ZERO750`, `SOAP100`) and adds 20 realistic Kirana products across **Rice, Atta, Dal, Sugar & Salt** (`RICE5KG`, `ATTA10K`, `TOOR1KG`, `SUGAR1K`, `SALT1KG`), **Cooking Oil & Spices** (`MOIL1L`, `SOIL1L`, `HALDI200`, `MIRCH200`), **Biscuits, Snacks & Noodles** (`PARLE250`, `NOOD280`, `CHIPS50`, `BHUJ200`), **Tea & Beverages** (`TEA250`, `COFF100`, `MANGO1L`), and **Personal Care & Household** (`PASTE150`, `HOIL200`, `DET1KG`, `DISH500`), each with English, Hindi, and Hinglish aliases.
- **Intelligent Unit Conversion & Mismatch Resolution:**
  - Exact weight/volume requests convert automatically (`3 kg toor dal` → `3 packs`, `400 g haldi` → `2 packs`, `2 litres mustard oil` → `2 bottles`, `10 kg basmati rice` → `2 bags`).
  - Non-exact package sizes (e.g., `3 kg chawal` vs `Basmati Rice 5 kg` bags) show a clear mismatch explanation with 1-click resolution (`Use 1 bag (5 kg)`), manual quantity editing, **Switch item**, and **Voice correction** (`"10 kg"` → `2 bags` or `"2 bags"`).
- **Variant Ambiguity & Inventory Validation:**
  - `"Coke 750"` pauses for variant selection (`Classic Cola 750 ml` vs `Zero Cola 750 ml`).
  - Ordering more than available stock (e.g., `15 bottles of Zero Cola 750 ml` against `12` in stock) blocks confirmation until adjusted.
- **Order Confirmation & Stock Deduction:**
  - Once all checks clear, click **Confirm order** → view the immutable sales order at `/orders/{id}`, test **Copy confirmation** and **Print order** (A4 portrait), and check `/catalogue` and `/orders` to verify atomic stock deduction and order persistence.

### 6. Extraction Modes (Local Default & Optional Gemini)
- **Credential-Free Local Extraction (Default):** Without a `.env` file or `GEMINI_API_KEY`, OrderFlow runs completely offline using its deterministic **Local Intelligent Engine** (`Local engine` badge).
- **Optional Gemini-Powered Extraction:** If you pass a valid `GEMINI_API_KEY` environment variable, OrderFlow uses **Gemini** (`AI · Gemini` badge) as primary extractor and automatically falls back to the Local Engine on timeouts, rate limits, auth/network errors, or invalid model responses.

### 7. Stopping the Application
- Stop containers while preserving database state:
  ```bash
  docker compose down
  ```
- Stop containers and reset the PostgreSQL volume back to clean demo fixtures:
  ```bash
  docker compose down -v
  ```

*(For local Node.js development without Docker, see [Setup & Local Run](#setup--local-run-with-optional-supabase--gemini) below.)*

---

## Key Capabilities (Stage A)

- **Wispr Flow-First Capture (`OF-01`):** Focusable native `<textarea>` fields for full order instructions and per-row voice corrections—no custom audio capture or browser microphone hijacking. Keyboard editing and manual entry remain first-class fallbacks.
- **Multilingual Order Intelligence (`OF-02`):** Schema-constrained Gemini structured extraction (`ThinkingLevel.MINIMAL`, 12s timeout, 2,048 output token ceiling) with strict Zod validation, verbatim substring evidence verification, and ungrounded number rejection across English, Hindi (Devanagari), and Hinglish.
- **Deterministic Normalization & Resolution (`OF-03`):**
  - NFKC, whitespace, case, and Unicode/Devanagari digit (`०–९`) normalization.
  - Bounded English/Hindi/Hinglish number-word lexicon (rejects fractions, ranges, zero, negative, and > 9,999 quantities).
  - Unit compatibility checks (`bottle`, `pack`, `piece`, `bag`/`bori`, `kg`, and `dozen` strictly for `piece`-sold SKUs).
  - Exact SKU → exact name → normalized `name_key` → exact curated alias → trigram suggestions (`>= 0.30`, never auto-selected).
  - `Asia/Kolkata` date anchoring with month/year rollover, explicit review prompts for `"kal"`, and AM/PM clarification for bare times like `"before 10"`.
  - Per-row voice/text corrections preserve all unrelated lines intact.
- **Stock-Safe Review & Signing (`OF-04`):** Exact integer paise arithmetic with half-up rounding (`floor((gross * bps + 5000) / 10000)`), customer usual-discount enforcement, and 10-minute HMAC-SHA256 signed preview tokens binding actor, workspace, draft UUID, and canonical content digest.
- **Atomic & Idempotent Confirmation (`OF-05`):** Single PostgreSQL transaction acquiring a transaction-scoped advisory lock on `(workspace_id, draft_id)`, shared row locks in fixed order (`customer` → `products` sorted by SKU → `stock FOR UPDATE`), stale-price/stock/active revalidation, negative `stock_movements` ledger insertion, and idempotent replay recovery (`201` first commit, `200` replay, `409` changed-content conflict, `410` expired fresh preview).
- **Immutable Outputs & Workspace Views (`OF-06`, `OF-07`):** Historical order snapshots unaffected by later catalogue price changes, A4 portrait print stylesheet (`@media print`), deterministic English customer confirmation text with clipboard-denial fallback, today's order counter (`Asia/Kolkata`), and paginated Orders, Catalogue, and Customers search views.

---

## Architecture & Trust Boundaries

```mermaid
flowchart LR
  Voice[Operator speaks] --> Flow[Installed Wispr Flow]
  Flow -->|inserts editable text| UI[Browser order workbench]
  UI -->|same-origin JSON| API[Next.js route handlers]
  API -->|valid GEMINI_API_KEY| Gemini[Gemini structured extraction]
  API -->|no key or auto-fallback| Local[Local Intelligent Engine]
  Gemini -.->|timeout / error / invalid| Local
  Gemini --> Resolve[Deterministic resolver & preview]
  Local --> Resolve
  Resolve --> DB[(PostgreSQL + RLS)]
  UI -->|signed preview token| Confirm[Atomic confirmation service]
  Confirm --> DB
  DB -->|immutable snapshots| Output[Order detail, A4 print & copy draft]
  Auth[Supabase Auth / Local Demo Mode] -->|verified session| API
```

### Security & Tenant Isolation
- **Non-exposed schema:** All business tables reside in the `orderflow` schema (outside Supabase's `public` Data API schema).
- **Row-Level Security:** Every workspace table enforces `FORCE ROW LEVEL SECURITY` for the restricted `orderflow_runtime` role (`NOBYPASSRLS`, `SELECT`-only on master tables, `SELECT`/`INSERT` on orders/lines/movements, `UPDATE (on_hand, updated_at)` on `stock`).
- **Transaction-local actor identity:** `withActorTx` sets `set_config('app.actor_id', userId, true)` (and `SET LOCAL ROLE orderflow_runtime` when configured) per transaction so connection pool reuse never leaks tenant state.
- **Same-origin & no-store:** State-changing endpoints enforce `Origin` header validation and return `Cache-Control: no-store`.
- **Zero-privilege model:** Gemini receives only the utterance and minimal draft labels—never catalogue prices, stock counts, unrelated customers, or database credentials. Prompts, tokens, and addresses are excluded from logs.

---

## Tech Stack (Pinned Dependencies)

| Layer | Package / Service | Version | Purpose |
|---|---|---|---|
| Full-stack Web | `next`, `react`, `react-dom` | `16.4.6`, `19.3.1` | App Router UI + Node API route handlers |
| Language & Validation | `typescript`, `zod` | `7.0.2`, `4.6.7` | Strict static types and runtime contract validation |
| Database & Auth | `pg`, `@supabase/supabase-js`, `@supabase/ssr` | `8.23.1`, `2.119.2`, `0.12.7` | PostgreSQL pool, RLS transactions, Supabase Auth cookies |
| Extraction Model | `@google/genai` | `3.6.1` | Structured JSON extraction (`gemini-3.5-flash` / `gemini-3.5-flash-lite`) |
| Testing | `vitest`, `@playwright/test`, `tsx` | `5.1.2`, `1.65.1`, `4.23.15` | Unit/contract, real PostgreSQL, and browser E2E checks |

---

## Project Structure

```text
C:\Vyapar_Mitra
├── db/
│   ├── local-dev-auth-setup.sql          # auth.users stub for non-Supabase local PostgreSQL
│   └── migrations/
│       ├── 0001_initial_schema.sql       # orderflow schema, constraints, indexes, RLS, role
│       ├── 0002_seed_fixtures.sql        # Synthetic workspaces, 23 Kirana SKUs, aliases, stock
│       ├── 0003_runtime_row_locks.sql    # Membership-verified FOR SHARE helper
│       └── 0004_customer_creation_rls.sql # Runtime customer INSERT policy & active uniqueness
├── scripts/
│   ├── migrate.ts                        # Ordered SQL migration runner (db:migrate)
│   ├── seed.ts                           # Supabase Auth demo users + fixture seed (db:seed)
│   ├── verify-seed.ts                    # RLS isolation & opening balance check (db:verify)
│   ├── reset-demo.ts                     # Reset synthetic demo workspaces (db:reset)
│   ├── check-gemini.ts                   # Verify Gemini model availability & signing secret
│   └── smoke-extract.ts                  # Live multilingual Gemini extraction smoke check
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── confirm/route.ts          # POST /api/confirm
│   │   │   ├── customers/route.ts        # GET  /api/customers & POST /api/customers
│   │   │   ├── extract/route.ts          # POST /api/extract
│   │   │   ├── health/route.ts           # GET  /api/health
│   │   │   ├── orders/route.ts           # GET  /api/orders
│   │   │   ├── orders/[id]/route.ts      # GET  /api/orders/{id}
│   │   │   ├── preview/route.ts          # POST /api/preview
│   │   │   └── products/route.ts         # GET  /api/products
│   │   ├── catalogue/page.tsx            # /catalogue
│   │   ├── customers/page.tsx            # /customers
│   │   ├── orders/
│   │   │   ├── new/page.tsx              # /orders/new (capture & review workbench)
│   │   │   ├── [id]/page.tsx             # /orders/{id} (snapshot, A4 print, copy)
│   │   │   └── page.tsx                  # /orders (cursor-paginated history)
│   │   ├── signin/page.tsx               # /signin
│   │   ├── globals.css                   # Design system tokens & @media print A4 layout
│   │   ├── layout.tsx
│   │   └── page.tsx                      # Home dashboard
│   ├── components/
│   │   ├── AppShell.tsx
│   │   ├── CatalogueListClient.tsx
│   │   ├── CustomersListClient.tsx
│   │   ├── OrderDetailClient.tsx
│   │   ├── OrdersListClient.tsx
│   │   ├── SignInForm.tsx
│   │   └── order/
│   │       ├── OrderWorkbench.tsx
│   │       └── WisprHelpModal.tsx
│   └── lib/
│       ├── intelligence/
│       │   ├── local/
│       │   │   ├── dealer-resolver.ts    # Database-backed fuzzy/phonetic/locality dealer scoring
│       │   │   ├── extractor-engine.ts   # Deterministic multilingual segmentation & validation
│       │   │   ├── normalizer.ts         # Devanagari transliteration, Hinglish numbers & units
│       │   │   ├── product-resolver.ts   # Layered SKU, alias, variant & size-mismatch resolver
│       │   │   └── similarity.ts         # Phonetic, Damerau-Levenshtein & token similarity
│       │   ├── extractor.ts              # Gemini primary + Local engine fallback orchestrator
│       │   ├── resolver.ts               # Customer/SKU/variant/amendment resolution
│       │   ├── schema.ts                 # Extraction Zod & JSON schemas + grounding validator
│       │   └── trigram.ts                # pg_trgm-compatible trigram similarity
│       ├── orders/
│       │   ├── catalog.ts                # Workspace-scoped queries & cursor pagination
│       │   ├── confirm.ts                # Atomic confirmation transaction & snapshot loader
│       │   ├── formatters.ts             # Deterministic confirmation draft & IST timestamps
│       │   ├── preview.ts                # Pricing, stock checks, and signed quote builder
│       │   ├── quota.ts                  # Atomic minute_actor (10) & day_workspace (100) caps
│       │   └── token.ts                  # HMAC-SHA256 canonical preview token signing
│       ├── supabase/client.ts            # Browser Supabase Auth client
│       ├── auth.ts                       # Server session verification & workspace lookup
│       ├── dates.ts                      # Asia/Kolkata date anchoring & AM/PM parsing
│       ├── db.ts                         # Bounded pg.Pool & withActorTx RLS wrapper
│       ├── env.ts                        # Server environment accessors
│       ├── errors.ts                     # AppError & stable API error envelopes
│       ├── money.ts                      # Exact integer paise math & INR formatting
│       ├── normalize.ts                  # NFKC, Devanagari digits, number words, units
│       ├── page-auth.ts                  # Protected page redirect helper
│       └── security.ts                   # Same-origin guard & no-store responses
├── tests/
│   ├── db/postgres-integration.test.ts   # Real PostgreSQL concurrency, RLS & ledger tests
│   ├── e2e/orderflow.spec.ts             # Playwright browser verification
│   ├── extraction/contract.test.ts       # Extraction contract & failure replay tests
│   └── unit/
│       ├── money-and-dates.test.ts
│       ├── normalize-and-resolve.test.ts
│       ├── security.test.ts
│       └── token-and-formatters.test.ts
├── .env.example
├── next.config.ts
├── package.json
├── playwright.config.ts
├── render.yaml
├── tsconfig.json
└── vitest.config.ts
```

---

## Setup & Local Run (With Optional Supabase & Gemini)

### 1. Prerequisites
- **Node.js LTS** (`v26.13.1` / npm `11.20.0`)
- **Supabase project** (PostgreSQL + Auth) or standalone PostgreSQL (`--local-auth`)
- **Google Gemini API key**
- **Wispr Flow** installed on Windows for live voice dictation (`OF-01`)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your credentials:

```env
DATABASE_MIGRATION_URL=postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres
DATABASE_RUNTIME_URL=postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres
# Optional when using Supabase Session Pooler over IPv4 so transactions execute as orderflow_runtime:
DATABASE_RUNTIME_SET_ROLE=orderflow_runtime

NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>

GEMINI_API_KEY=<your-gemini-api-key>
# Use gemini-3.5-flash or gemini-3.5-flash-lite for <3s extraction latency
GEMINI_MODEL=gemini-3.5-flash-lite

ORDERFLOW_SIGNING_SECRET=<at-least-32-bytes-random-secret>
ORDERFLOW_SIGNING_KEY_ID=v1

NEXT_PUBLIC_APP_URL=http://localhost:3000
NODE_ENV=development
```

> **Supabase IPv4 note:** Direct `db.<project-ref>.supabase.co` endpoints resolve to IPv6 only on free plans. On IPv4-only networks, use Supabase's **Session Pooler** URI (`aws-0-<region>.pooler.supabase.com:5432`) with `DATABASE_RUNTIME_SET_ROLE=orderflow_runtime`.

### 4. Migrate, Seed & Verify Database
```bash
npm run db:migrate    # Pass -- --local-auth if running against plain local PostgreSQL without Supabase
npm run db:seed       # Provisions demo Auth accounts + synthetic workspaces A & B
npm run db:verify     # Verifies RLS unset-actor denial, tenant isolation, and opening stock
```

### 5. Build & Start
```bash
npm run build
npm run start
# Or for development:
npm run dev
```

Open `http://localhost:3000`. Readiness probe is at `GET /api/health`.

---

## Seeded Demo Accounts & Synthetic Fixtures

| Workspace | Email | Password (default in `scripts/seed.ts`) |
|---|---|---|
| Bharat FMCG Wholesale (Demo) | `operator.a@orderflow.local` | `OrderFlowDemoA!2026` |
| Metro Agencies (Isolation Test) | `operator.b@orderflow.local` | `OrderFlowDemoB!2026` |

### Workspace A Seeded Records (`SCHEMA.md`)
- **Customers:**
  - `Sharma Traders` (`Park Road`, default address `14 Park Road`, usual discount `500 bps` / `5.00%`)
  - `Gupta Stores` (`East Market`, `Shop 12, East Market`, `0 bps`)
  - `Gupta Stores` (`West Market`, `Plot 7, West Market`, `250 bps` / `2.50%`)
- **Products & Opening Stock:** 23 Workspace A Kirana SKUs (`COLA750`, `ZERO750`, `SOAP100`, `RICE5KG`, `ATTA10K`, `TOOR1KG`, `SUGAR1K`, `SALT1KG`, `MOIL1L`, `SOIL1L`, `HALDI200`, `MIRCH200`, `PARLE250`, `NOOD280`, `CHIPS50`, `BHUJ200`, `TEA250`, `COFF100`, `MANGO1L`, `PASTE150`, `HOIL200`, `DET1KG`, `DISH500`) — see `/catalogue` or [0002_seed_fixtures.sql](db/migrations/0002_seed_fixtures.sql) for all prices, variants, and opening stock.
- **Curated Aliases:**
  - `"coke 750"` → maps to both `COLA750` and `ZERO750` (demonstrates ambiguity review)
  - `"classic 750"` → maps uniquely to `COLA750`
  - `"neem sabun"` and `"नीम साबुन"` → map uniquely to `SOAP100`
- **Golden Order Math:** `2 × COLA750` (`₹80.00`) + `3 × SOAP100` (`₹90.00`) = `₹170.00` gross − `₹8.50` (`5%`) discount = **`₹161.50`** total; remaining stock becomes `28` and `47`.

Reset the synthetic demo workspaces back to clean opening balances at any time:
```bash
npm run db:reset
```

---

## API & UI Endpoints

### HTTP API (`Cache-Control: no-store`)
| Method & Path | Description |
|---|---|
| `GET /api/health` | Liveness + database readiness check & latest migration version |
| `POST /api/extract` | Enforces per-actor/min (10) & workspace/day (100) quotas, extracts mentions via Gemini, resolves against workspace master data |
| `POST /api/preview` | Validates stock/terms, calculates integer paise totals, returns 10-minute HMAC-signed token or `422` business issues |
| `POST /api/confirm` | Verifies signed token, acquires advisory & row locks, commits order/lines/stock deduction atomically (`201` new / `200` replay) |
| `GET /api/orders` | Cursor-paginated confirmed orders (`25` per page, newest first) |
| `GET /api/orders/{id}` | Immutable saved order snapshot |
| `GET /api/products` | Searchable workspace catalogue (`?q=...&cursor=...`) |
| `GET /api/customers` | Searchable workspace customers (`?q=...&cursor=...`) and duplicate check (`?checkName=...&locality=...`) |
| `POST /api/customers` | Creates a workspace-scoped customer after duplicate validation and invalidates the catalog cache |

### Pages
- `/signin` — Pre-provisioned operator sign-in
- `/` — Home dashboard (`Today` confirmed count in `Asia/Kolkata`, recent orders)
- `/orders/new` — Dictation capture, ambiguity/short-stock review, row voice correction, confirm
- `/orders` — Paginated order history
- `/orders/{id}` — Immutable sales order snapshot, A4 portrait print, copyable confirmation draft
- `/catalogue` — Read-only SKU, price, and stock search
- `/customers` — Read-only customer, locality, and usual discount search

---

## Testing & Verification

| Suite | Command | Coverage |
|---|---|---|
| TypeScript | `npm run typecheck` | `tsc --noEmit` across app, scripts, and tests |
| Unit & Extraction Contract | `npm run test:unit` | 11 files, 58 tests: paise rounding, `Asia/Kolkata` dates/`kal`/AM-PM, NFKC/Devanagari/Hinglish normalization, unit conversion, local entity similarity/resolvers/extractor, Gemini -> Local fallback orchestration, Kirana & customer creation, HMAC tokens, deterministic confirmation copy, same-origin checks |
| Real PostgreSQL Integration | `npm run test:db` | 11 tests against live PostgreSQL + RLS: concurrent last-stock oversell barrier, simultaneous same-draft `201`/`200` replay, changed-content `409`, stale price `409`, mid-tx rollback, expired fresh `410` vs committed replay `200`, shared-pool RLS isolation, `opening_qty + sum(delta) = on_hand`, **Local Engine -> Preview -> Confirm**, and dynamic customer persistence + duplicate prevention |
| Browser E2E (Playwright) | `npm run test:e2e` | 6 tests (set `E2E_OPERATOR_EMAIL` & `E2E_OPERATOR_PASSWORD` for authenticated flow): auth redirect, invalid login, 320px reflow, timeout recovery, out-of-order extraction race, `Local engine` & `Match %` UI badges, `Coke 750` variant pick, `₹161.50` confirm, reload, clipboard-denial fallback, dynamic customer creation, and unit conversion + mismatch resolution |
| Local Engine Benchmark | `npx tsx scripts/eval-local-engine.ts` | 20-case multilingual offline benchmark reporting accuracy, false auto-select rates, clarification trigger rate, and latency (see [EVALS.md](EVALS.md)) |
| Live Gemini Smoke Check | `npx tsx scripts/check-gemini.ts`<br>`npx tsx scripts/smoke-extract.ts` | Model availability + live English, Hindi (Devanagari), and Hinglish extraction timing when `GEMINI_API_KEY` is configured |

---

## Stage A Live Wispr Flow Rehearsal (`PHASES.md`)

1. Run `npm run db:reset` and start the server (`npm run start`).
2. Launch the installed **Wispr Flow** desktop client and verify microphone permissions and English/Hindi/Hinglish settings.
3. Open `http://localhost:3000` in Chrome and sign in as `operator.a@orderflow.local`.
4. Go to **New order**, focus **Order instruction**, and dictate with your Flow shortcut:
   > *"Sharma Traders, two bottles of Coke 750 and three packs of neem sabun. Usual discount. Deliver tomorrow before ten AM."*
5. Press **Review order**, use **Voice correction** on the Coke row to dictate `"classic 750"`, verify **₹161.50** and **29 Nov 2026**, and click **Confirm order**.
6. Verify **Copy confirmation** and **Print order** (`Ctrl+P` A4 preview), check **Catalogue** shows `28` (`COLA750`) and `47` (`SOAP100`), and verify a short-stock request on `ZERO750` (e.g., `15` bottles vs `12` on hand) is blocked from confirmation.

---

## Deployment (Render)

[render.yaml](render.yaml) configures a single Node web service (`npm ci && npm run build`, `npm run start`, health check `/api/health`). Set `DATABASE_RUNTIME_URL`, `DATABASE_RUNTIME_SET_ROLE` (if using Supavisor), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `ORDERFLOW_SIGNING_SECRET`, and `NEXT_PUBLIC_APP_URL` in Render before deploying. Run migrations via `npm run db:migrate` from a deploy job with `DATABASE_MIGRATION_URL`.

---

## Specification Documents

- [PRD.md](PRD.md) — Product requirements, target users, and release scope (`OF-01`–`OF-09`)
- [TRD.md](TRD.md) — Technical requirements, Wispr Flow boundary, extraction & API contracts
- [ARCHITECTURE.md](ARCHITECTURE.md) — System boundaries, locking/confirmation sequence, RLS & operations
- [SCHEMA.md](SCHEMA.md) — Physical PostgreSQL schema, paise math, RLS policies, and fixtures
- [APP_FLOW.md](APP_FLOW.md) — Operator journeys, draft state machine, and customer confirmation copy
- [DESIGN.md](DESIGN.md) — Layout, visual palette, state copy, WCAG 2.2, and print rules
- [RULES.md](RULES.md) — Engineering invariants and Stage A/B/C change boundaries
- [PHASES.md](PHASES.md) — Stage A/B/C roadmap and golden rehearsal script
- [TESTING.md](TESTING.md) — Acceptance gates, automated checks, and evaluation plan
- [EVALS.md](EVALS.md) — Offline multilingual benchmark corpus and Local Engine evaluation metrics
- [TEST_PLAN.md](TEST_PLAN.md) — Automated verification matrix, fallback scenarios, and Docker test checklist
- [MEMORY.md](MEMORY.md) — Persistent development context and verification status
