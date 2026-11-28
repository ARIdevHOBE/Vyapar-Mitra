# VyaparVaani (OrderFlow) — Persistent Project Memory

Last updated: 2026-11-28T14:13+05:30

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
  - **Live App Server:** Running on `http://localhost:3000` (production build).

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

## 5. Issues / Blockers / Pending Work
- Note: `GEMINI_MODEL` is set to `gemini-3.5-flash-lite` in `.env` because `gemini-3.5-flash` repeatedly exceeded the 12s timeout during live testing; this is reversible via `.env` once `gemini-3.5-flash` latency recovers.
- Live Wispr Flow voice dictation requires manual microphone/OS interaction by the operator on Windows (`C:\Users\Aritra\AppData\Local\WisprFlow\Wispr Flow.exe` is installed and currently not running).

## 6. Immediate Next Task
- Operator opens `http://localhost:3000` in Chrome, signs in as `operator.a@orderflow.local`, launches Wispr Flow, executes the Stage A golden rehearsal script in `PHASES.md` / `TESTING.md` (`OF-01`–`OF-06` + A4 print preview), and verifies stock changes to `28` and `47` before Stage B planning.
