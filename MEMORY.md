# VyaparVaani (OrderFlow) — Persistent Project Memory

Last updated: 2026-11-29T07:20+05:30

## 1. Project Overview
- **Product Name:** VyaparVaani / OrderFlow ("Speak an Order. Run a Business.")
- **Goal:** Multilingual (English, Hindi, Hinglish) voice-first B2B order management platform for FMCG wholesalers/distributors using installed Wispr Flow dictation into native editable fields, structured Gemini extraction, deterministic catalogue/customer/stock resolution, operator review, atomic PostgreSQL confirmation, and immutable sales order snapshots (print + copyable confirmation).
- **Current Delivery Target:** Stage A — Deliver one basket end-to-end (`OF-01` through `OF-07`).

## 2. Documentation Responsibility Map
- `PRD.md`: Target persona, competitive positioning, release scope (`OF-01`–`OF-09`), Stage A trade terms, validation criteria.
- `TRD.md`: Wispr Flow integration contract, stack decision record, Order Intelligence Engine rules, HTTP API contracts, latency/quota budgets.
- `ARCHITECTURE.md`: Modular monolith boundary map, confirmation sequence, RLS with transaction-local `app.actor_id`, health/recovery.
- `SCHEMA.md`: PostgreSQL physical tables in `orderflow` schema, integer paise arithmetic & rounding, reconciliation invariant, trigram/lookup indexes, RLS policies, synthetic fixtures.
- `APP_FLOW.md`: Navigation screens, golden journey, draft state machine, clarification/exception paths, deterministic customer confirmation text.
- `DESIGN.md`: Responsive layout, visual system, exact UI state copy, WCAG 2.2 accessibility, A4 portrait print stylesheet.
- `RULES.md`: Non-negotiable engineering invariants.
- `PHASES.md`: Master implementation roadmap (Stage A 0–12h timeline, critical path, rehearsal script).
- `TESTING.md`: Acceptance gates for `OF-01`–`OF-09`, unit/extraction/DB/Playwright/security checks.

## 3. Current Phase & Task Status
- **Completed:**
  - **Environment & Credentials:** Node.js `v26.13.1`, npm `11.20.0`, Playwright Chromium `159` installed; Wispr Flow `1.6.1631` located at `C:\Users\Aritra\AppData\Local\WisprFlow\Wispr Flow.exe`. `.env` configured with Supabase (`https://plbhmnvjjjdcxfkifxyg.supabase.co`, IPv4 Session Pooler `aws-0-ap-southeast-1.pooler.supabase.com:5432` with `DATABASE_RUNTIME_SET_ROLE=orderflow_runtime`), `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite`, and random 32-byte `ORDERFLOW_SIGNING_SECRET`.
  - **Database Migrations & Seeding:** Applied `0001_initial_schema.sql`, `0003_runtime_row_locks.sql` (membership-verified `orderflow.lock_order_refs` `SECURITY DEFINER` `FOR SHARE` helper so `orderflow_runtime` keeps `SELECT`-only privileges on `customers` and `products`), and `0002_seed_fixtures.sql`. Provisioned Supabase Auth demo accounts `operator.a@orderflow.local` and `operator.b@orderflow.local`.
  - **Gemini Integration Fix:** Confirmed `gemini-3.5-flash` is listed but repeatedly exceeded the 12s timeout under current API latency even with `ThinkingLevel.MINIMAL`. Updated `src/lib/intelligence/extractor.ts` to use `ThinkingLevel.MINIMAL` + `dns.setDefaultResultOrder('ipv4first')` and configured `GEMINI_MODEL=gemini-3.5-flash-lite`, achieving 1.7–2.4 s extraction latency across English, Hindi (Devanagari), and Hinglish.
  - **Runtime & UI Fixes During Verification:**
    - Combined Supabase session + workspace lookup into single `withActorTx` transactions in `/api/extract`, `/api/preview`, and `/api/confirm` (`src/lib/auth.ts`).
    - Raised pool `connectionTimeoutMillis` to 15s (`max: 5`) and added `AbortController` cancellation on superseded `/api/preview` requests and `aria-label` stability on `Review order` / `Confirm order` buttons in `OrderWorkbench.tsx`.
    - Updated `SignInForm.tsx` to use `window.location.assign(nextPath)` so SSR receives the newly-set Supabase session cookie cleanly.
    - Added `scripts/reset-demo.ts` (`npm run db:reset`) for Stage A synthetic workspace reset.
  - **Hackathon Packaging, Docker Compose & Credential-Free Demo Mode:**
    - Updated `.gitignore` (excludes `node_modules/`, `.next/`, `*.tsbuildinfo`, `next-env.d.ts`, `.env*` except `!.env.example`, test reports, logs) and created `.dockerignore`.
    - Added `Dockerfile` (multi-stage `node:22-alpine` with `NEXT_OUTPUT_STANDALONE=1`), `docker-compose.yml` (`postgres:16-alpine` `db` + `app` on port `3000`), and `scripts/docker-init.mjs` (idempotent local auth stub, migrations, and Stage A fixture seeding without external credentials).
    - Added credential-free local demo fallback in `src/lib/env.ts`, `src/lib/auth.ts`, `src/app/signin/page.tsx`, and `src/components/AppShell.tsx` when `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` are absent (no `.env` required to open `/` or `/orders/new`).
    - Updated `README.md` with Docker Compose quick-start (credential-free), optional Supabase/Gemini env guide, Wispr Flow workflow walkthrough, and verification commands.
    - Added `tests/unit/demo-fallback.test.ts` (4 tests) verifying credential-free Supabase fallback, local demo signing secret fallback, short-secret rejection, and graceful `PROVIDER_UNAVAILABLE` when `GEMINI_API_KEY` is missing.
    - Initialized local Git repository (`main` branch) and pushed to `https://github.com/ARIdevHOBE/Vyapar-Mitra.git`; tracked repository size is ~192 KiB (well under 10 MB), with 10,000+ lines of original code in `src/`, `db/`, `scripts/`, and `tests/`.
  - **Documentation:** Created comprehensive `README.md` covering architecture, trust boundaries, pinned stack, repository structure, environment setup, Supabase/PostgreSQL & Gemini configuration, seeded fixtures, API/UI routes, testing commands, Stage A Wispr Flow rehearsal, and Render deployment.
  - **Local Intelligence Engine — Phase 3 (Entity Resolution):** Implemented `src/lib/intelligence/local/similarity.ts` (Damerau-Levenshtein, phonetic Hinglish/English normalizer, consonant skeleton, token coverage, trigram), `dealer-resolver.ts`, and `product-resolver.ts` with 90+/70-89/<70 heuristic thresholds, margin checks, and generic/variant ambiguity protection. `npm run test:unit` passes 41/41 tests (8 files).

## 4. Testing & Verification Status
- `npm run typecheck` (`tsc --noEmit`): **PASS**
- `npm run test:unit` (`vitest run tests/unit tests/extraction`): **PASS** (6 files, 30 tests)
- `npx next build --webpack`: **PASS** (15 routes built; note: `next build` with Turbopack hits Windows sandbox NTFS junction `EPERM` on `.next/node_modules/pg-*`, while webpack build and Linux Docker standalone build succeed)
- Docker Compose live container verification: **BLOCKED ON THIS HOST** (`docker` / `podman` CLI not installed on this Windows machine; `Dockerfile`, `docker-compose.yml`, and `scripts/docker-init.mjs` must be executed on a Docker-enabled host)
- Live Gemini multilingual smoke (`scripts/smoke-extract.ts` with `gemini-3.5-flash-lite`): **PASS** (English `2157 ms`, Hindi Devanagari `1702 ms`, Hinglish `2032 ms`)
- `npm run test:db` (`tests/db/postgres-integration.test.ts` against Supabase): **PASS** (8/8 tests: concurrent last-stock oversell barrier, simultaneous same-draft replay 201/200, changed-content 409 conflict, stale price 409, mid-tx rollback, expired fresh 410 vs expired committed replay 200, tenant isolation & shared-pool `app.actor_id` clearing, reconciliation invariant)
- `npm run test:e2e` (`tests/e2e/orderflow.spec.ts` against live Next.js + Supabase + Gemini): **PASS** (3/3 tests: unauthenticated redirect, invalid credentials error, 320px reflow + timeout recovery + out-of-order extraction race + Coke 750 collision + ₹161.50 confirmation + reload + clipboard-denial fallback)
- Post-E2E `npm run db:verify` confirmed `COLA750=28`, `SOAP100=47`, `ZERO750=12`, and RLS isolation.
- **Pending (Manual / Operator-Owned Gate):**
  - `OF-01` / Stage A Rehearsal (`PHASES.md` Rehearsal Script): Live Windows Chrome + installed Wispr Flow dictation into `Order instruction` and row correction field, A4 print preview check (`Ctrl+P`), and short screen capture with real Flow indicator.

## 5. Local Engine Implementation Progress
- **Phase 4 & 5 (Structured Extraction & Validation) — COMPLETE:**
  - Implemented `src/lib/intelligence/local/extractor-engine.ts` (`runLocalExtraction`) handling metadata/delivery/priority/payment/packaging notes, cue-first + positional dealer detection, multi-item segmentation preserving product size numbers when quantity follows product, inline `nahi` corrections, amend-mode operations, unsupported intent detection, irrelevant noise rejection, and strict verbatim grounding (`validateExtractionGrounding`).
  - Integrated confidence thresholds and decision metadata (`confidenceScore`, `decision`, `mapLocalProductMatch`, `localDiagnostics`) into `src/lib/intelligence/resolver.ts`.
  - Verified with `npm run typecheck` (0 errors) and `npm run test:unit` (9 files, 48/48 tests passing).
- **Phase 6 (Provider Selection, Fallback & Catalog Cache) — COMPLETE:**
  - Added placeholder/empty key detection (`isGeminiConfigured()`) in `src/lib/env.ts`.
  - Implemented `extractOrderWithFallback()` in `src/lib/intelligence/extractor.ts` prioritizing Gemini when validly configured and falling back cleanly to `runLocalExtraction` on missing/placeholder keys, auth errors, network errors, 429 rate limits, timeouts, and invalid/ungrounded outputs without throwing `PROVIDER_UNAVAILABLE` for missing keys.
  - Added strictly `(actorUserId, workspaceId)`-scoped 5s catalog cache (`getCachedWorkspaceCatalog` / `invalidateWorkspaceCatalogCache`) in `src/lib/orders/catalog.ts`, invalidated in `src/app/api/confirm/route.ts`, and wired `extractOrderWithFallback` + `meta` telemetry into `src/app/api/extract/route.ts`.
  - Updated `tests/unit/demo-fallback.test.ts` and added `tests/unit/provider-fallback.test.ts`; verified with `npm run typecheck` and `npm run test:unit` (10 files, 53/53 tests passing).
- **Phase 7 (Frontend Provider & Confidence Integration) — COMPLETE:**
  - Updated `src/components/order/OrderWorkbench.tsx` to preserve all valid resolved fields and display subtle extraction engine badges (`AI · Gemini` vs `Local engine` / `Local fallback engine` with latency) and match confidence badges (`Match X%`) alongside the existing Wispr Flow capture and ambiguity clarification controls.
  - Verified with `npm run typecheck`, `npm run test:unit` (53/53), and `npx next build --webpack` (exit code 0).
- **Phase 8 (Zero-Config Docker Configuration) — CONFIG VERIFIED (LIVE DAEMON BLOCKED ON THIS HOST):**
  - Updated `docker-compose.yml` to enforce `DATABASE_RUNTIME_SET_ROLE: orderflow_runtime` and added an `app` container healthcheck against `GET /api/health`.
  - Validated Compose schema cleanly via `docker compose config --quiet` (exit code 0). Live `docker compose up --build` could not be executed in this non-interactive session because Docker Desktop's Windows Linux engine pipe (`npipe:////./pipe/dockerDesktopLinuxEngine`) failed to start.
- **Phase 9 (Full Testing & Quantitative Evaluation) — COMPLETE:**
  - `npm run typecheck`: PASS (0 errors).
  - `npm run test:unit`: PASS (10 files, 53/53 tests).
  - `npm run test:db`: PASS (1 file, 10/10 PostgreSQL transactional/RLS/concurrency tests, including Local Engine end-to-end confirm and cross-tenant isolation).
  - `npm run test:e2e` (Chromium against production `next start` with `GEMINI_API_KEY` set to placeholder -> strictly Local Engine): PASS (4/4 tests, including `orderflow.spec.ts` golden journey and `local-provider-ui.spec.ts` badge/confidence/preservation checks).
  - `npx tsx scripts/eval-local-engine.ts` (20-case multilingual corpus, `GEMINI_API_KEY` unset): 20/20 (100.0%) dealer, 28/28 (100.0%) product, 28/28 (100.0%) qty, 28/28 (100.0%) unit, 20/20 (100.0%) full order accuracy, 0/16 (0.0%) incorrect dealer auto-select, 0/27 (0.0%) incorrect product auto-select, 10/20 (50.0%) clarification trigger rate, 16.66 ms avg / 32.79 ms max latency.
  - Post-E2E `npm run db:reset && npm run db:verify`: PASS (`COLA750=30`, `SOAP100=50`, `ZERO750=12`).
- **Phase 10 (Documentation & Judge Quickstart) — COMPLETE:**
  - Created `EVALS.md` and `TEST_PLAN.md`, and updated `README.md`, `ARCHITECTURE.md`, and `MEMORY.md` with Docker zero-config setup, Gemini-to-Local fallback architecture, and measured verification metrics.
  - Added prominent top-of-README **Judge Demo Check (Quick Start & Walkthrough)** instructions (zero-config Docker + optional local Node/Supabase setup + 5-minute step-by-step verification walkthrough), synced with `origin/main` (`5b6ce33`), and pushed the Local Intelligent Engine, tests, evaluations, and updated documentation to `main`.
- **Final MVP Enhancements & Critical Bug Fixes — COMPLETE:**
  - **1. Expanded Kirana Product Catalogue:**
    - Updated `db/migrations/0002_seed_fixtures.sql` retaining `COLA750`, `ZERO750`, and `SOAP100` unchanged while adding 20 Kirana products across Rice/Atta/Dal/Sugar/Salt (`RICE5KG`, `ATTA10K`, `TOOR1KG`, `SUGAR1K`, `SALT1KG`), Cooking Oil & Spices (`MOIL1L`, `SOIL1L`, `HALDI200`, `MIRCH200`), Biscuits/Snacks/Noodles (`PARLE250`, `NOOD280`, `CHIPS50`, `BHUJ200`), Tea & Beverages (`TEA250`, `COFF100`, `MANGO1L`), and Personal Care & Household (`PASTE150`, `HOIL200`, `DET1KG`, `DISH500`) with English, Hindi (Devanagari), and Hinglish aliases and opening stock balances (`ON CONFLICT ... DO NOTHING` preserves existing orders & stock).
  - **2. Dynamic Customer Creation & Duplicate Prevention:**
    - Added `db/migrations/0004_customer_creation_rls.sql` granting `INSERT` on `orderflow.customers` to `orderflow_runtime`, adding RLS policy `customers_insert_member`, and enforcing active uniqueness via `uq_customers_workspace_name_locality_active` on `(workspace_id, name_key, lower(btrim(locality)))`.
    - Added `checkWorkspaceCustomerDuplicates` and `createWorkspaceCustomer` in `src/lib/orders/catalog.ts`, `DUPLICATE_CUSTOMER` / `POTENTIAL_DUPLICATE` error codes in `src/lib/errors.ts`, and `GET ?checkName=...` + `POST /api/customers` (with same-origin check, actor RLS transaction, duplicate checks, and catalog cache invalidation) in `src/app/api/customers/route.ts`.
    - Updated `src/lib/intelligence/resolver.ts` (`extractedCustomerText` on `CustomerResolution`) and `src/lib/intelligence/local/extractor-engine.ts` (leading-clause & Devanagari cue unfamiliar-customer detection) so unfamiliar names are surfaced without corrupting product rows.
    - Updated `src/components/order/OrderWorkbench.tsx` and `src/components/CustomersListClient.tsx` with inline **Add New Customer** flow (auto-populated extracted name, Wispr Flow / manual inputs for locality, address, optional discount %, duplicate check & confirmation UI, automatic selection including auto-selecting the newly added customer's given delivery address, and full draft preservation).
  - **3. UI Alerts, Required Field Indicators & Natural Messaging:**
    - Added `.required-star` (`#DC2626`) in `src/app/globals.css` and marked all required fields (`SignInForm.tsx`, `OrderWorkbench.tsx`).
    - Redesigned alerts in `src/app/globals.css` and `src/components/AlertIcons.tsx` (solid blue info `#328AF1`, solid coral-red error/validation `#F25454`, and solid green success `#36C254` strictly on `OrderDetailClient.tsx` post-order confirmation) and replaced `"Row 1"` / code-like messages with item/customer names across `OrderWorkbench.tsx`, `WisprHelpModal.tsx`, `dealer-resolver.ts`, `product-resolver.ts`, `resolver.ts`, and `preview.ts`.
  - **4. Critical Bug Fix — Intelligent Unit Conversion & Confirmation Blockers:**
    - Added `parsePackageMeasure`, `parseMeasurementScalar`, `isMeasurementUnit`, and `resolveProductUnitConversion` in `src/lib/normalize.ts` for exact mass (`kg`/`g`) and volume (`l`/`ml`) conversions into catalogue selling units (`3 kg` Toor Dal `1 kg` → `3 packs`, `10 kg` Basmati Rice `5 kg` → `2 bags`, `2 litres` Mustard Oil `1 L` → `2 bottles`, `400 g` Turmeric Powder `200 g` → `2 packs`) without ever blindly keeping raw quantities when incompatible.
    - Fixed `isProductSizeNumber` and `splitIntoItemSegments` in `src/lib/intelligence/local/extractor-engine.ts` so leading measurement quantities (`"400 g Turmeric Powder"`, `"2 litres Mustard Oil"`, `"10 kg Basmati Rice"`) are extracted as order quantities rather than skipped as pack-size suffixes.
    - Updated `src/lib/intelligence/resolver.ts` (including strict exact-token single-product fallback for Gemini product names without size suffixes, plus `isPureQtyOrUnitAmend` so `"10 kg"` / `"2 bags"` voice corrections keep the current item), `src/lib/intelligence/extractor.ts` (Gemini measurement prompt guidance), `src/lib/intelligence/local/product-resolver.ts`, and `src/lib/orders/preview.ts` (measurement conversion validation and suppressing redundant `INVALID_QUANTITY` when `INCOMPATIBLE_UNIT` already blocks).
    - Updated `src/components/order/OrderWorkbench.tsx` (`mergeDisplayLineIssues` deduplication eliminating double alerts, `applySellingUnitQuantity` 1-click package suggestions like `Use 1 bag (5 kg)`, immediate clearing of `INCOMPATIBLE_UNIT` + unit normalization on manual quantity edit or `selectProductForRow`, and `From ...` conversion badges).
  - **Verification Results (2026-11-29):**
    - `npm run db:migrate && npm run db:seed && npm run db:verify`: **PASS** (`0004_customer_creation_rls` applied, 23 Workspace A products seeded, RLS unset-actor & tenant isolation PASS).
    - `npm run typecheck`: **PASS** (0 errors).
    - `npm run test:unit`: **PASS** (11 files, 58/58 tests, including unit conversion & voice amendment tests in `tests/unit/kirana-and-customers.test.ts`).
    - `npm run test:db`: **PASS** (1 file, 11/11 tests, including customer persistence, duplicate prevention, RLS isolation, and expanded Kirana SKU confirmation).
    - `npx tsx scripts/eval-local-engine.ts`: **PASS** (20/20 dealer, 28/28 product/qty/unit, 20/20 full order accuracy, 17.94 ms avg).
    - `npx next build --webpack`: **PASS** (15 routes built).
    - `npx playwright test --workers=1` in **Local Engine mode** (`kirana-and-customer.spec.ts` + `local-provider-ui.spec.ts` + `orderflow.spec.ts`): **PASS** (6/6 tests, 45.0 s).
    - `npx playwright test tests/e2e/kirana-and-customer.spec.ts tests/e2e/orderflow.spec.ts --workers=1` in **Live Gemini mode** (`gemini-3.5-flash-lite`): **PASS** (5/5 tests, 50.3 s).
    - `docker compose config --quiet`: **PASS**; tracked file size well below 10 MB.
  - **5. Final Documentation & Submission Readiness:**
    - Added **Quick Start & Demo Guide for Judges** to `README.md` (zero-config Docker startup at `http://localhost:3000`, automatic `0001`–`0004` DB init & 23-SKU Kirana seeding, Wispr Flow steps, tested English/Hindi/Hinglish instructions, customer creation, unit conversion, inventory validation, extraction modes, and stop/reset commands) and updated `PHASES.md` and `MEMORY.md` to final status.

## 6. Issues / Blockers / Pending Work
- Note: `GEMINI_MODEL` is set to `gemini-3.5-flash-lite` in `.env` because `gemini-3.5-flash` repeatedly exceeded the 12s timeout during live testing; this is reversible via `.env` once `gemini-3.5-flash` latency recovers.
- Live `docker compose up --build` container execution remains blocked on this Windows host because Docker Desktop's Linux engine pipe is not running here (`docker compose config --quiet` validates cleanly).
- Live Wispr Flow voice dictation requires manual microphone/OS interaction by the operator on Windows (`C:\Users\Aritra\AppData\Local\WisprFlow\Wispr Flow.exe` is installed and currently not running).

## 7. Immediate Next Task
- Hackathon MVP submission complete on `main` (`https://github.com/ARIdevHOBE/Vyapar-Mitra`).
