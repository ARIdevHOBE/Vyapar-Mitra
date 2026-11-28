# Verification & Test Plan (`TEST_PLAN.md`)

This plan documents all automated test suites, offline evaluation benchmarks, and deployment checks covering VyaparVaani (OrderFlow) with both **Gemini primary** and **zero-credential Local Intelligent Engine** execution.

## 1. Automated Verification Matrix

| Suite | Command | What It Verifies |
|---|---|---|
| **TypeScript Static Check** | `npm run typecheck` | Full strict TypeScript validation across `src/`, `scripts/`, and `tests/`. |
| **Unit & Contract Suite** | `npm run test:unit` | 10 Vitest files (53 tests): paise rounding, `Asia/Kolkata` date/AM-PM rules, NFKC/Devanagari/Hinglish normalization, local entity scoring & similarity thresholds, local structured extraction & grounding, provider selection + Gemini failure fallback (timeout/429/401/network/invalid JSON), workspace catalog caching, HMAC signing, same-origin security, and malformed LLM contract rejection. |
| **PostgreSQL Integration Suite** | `npm run test:db` | 10 tests against live PostgreSQL + RLS (`orderflow_runtime`): oversell concurrency barrier, idempotent replay (`201`/`200`), `409 CONFLICT_DRAFT` & `STALE_REVIEW`, mid-tx rollback, `410` expiry recovery, cross-tenant RLS pool safety, inventory reconciliation (`opening + sum(delta) = on_hand`), and end-to-end **Local Engine extraction -> `buildOrderPreview` -> `confirmOrderTransaction`** with zero Gemini key. |
| **Playwright Browser E2E** | `npm run test:e2e` | 4 Chromium specs verifying auth redirect, login failure handling, 320px responsive reflow, timeout recovery + out-of-order race protection, **`Local engine` badge + `Match %` confidence indicators**, `Coke 750` disambiguation while preserving `Neem Soap 100 g`, `₹161.50` confirmation, reload persistence, and clipboard-denial fallback. |
| **Production Build** | `npm run build` (or `npx next build --webpack` on Windows) | Verified Next.js standalone/production bundle compilation across all App Router pages and API routes. |
| **Local Extraction Benchmark** | `npx tsx scripts/eval-local-engine.ts` | Reproducible 20-case multilingual evaluation measuring dealer/product/quantity/unit/full-order accuracy, false auto-select rates, clarification trigger rate, and latency. |

## 2. Provider Fallback & Zero-Credential Scenarios

Verified via `tests/unit/provider-fallback.test.ts` and `tests/unit/demo-fallback.test.ts`:
1. **Unconfigured / empty / placeholder key:** (`undefined`, `""`, `"your_gemini_api_key_here"`, `"<GEMINI_API_KEY>"`, `"placeholder_*"`) -> `isGeminiConfigured()` returns `false`; `extractOrderWithFallback` runs `local-deterministic-v1` directly with `providerUsed: 'local'`, `fallbackUsed: false`, and zero outbound API calls. Never returns `503 PROVIDER_UNAVAILABLE`.
2. **Gemini primary success:** Valid key + healthy provider -> returns `providerUsed: 'gemini'`, `fallbackUsed: false`.
3. **Graceful Gemini fallback:** Simulated timeout (`EXTRACTION_TIMEOUT`), `429 RESOURCE_EXHAUSTED`, `401/403 API_KEY_INVALID`, `fetch failed` / `ECONNRESET`, or malformed/ungrounded JSON -> catches safely and completes extraction with `providerUsed: 'local'`, `fallbackUsed: true`, and sanitized non-sensitive `fallbackReason`.

## 3. Security & Privacy Checks

- **Prompt & Secret Hygiene:** Logs in `POST /api/extract` emit metadata only (`requestId`, `providerUsed`, `fallbackUsed`, `fallbackReason`, `model`, `elapsedMs`, token counts, line/issue counts); raw transcripts, addresses, API keys, and tokens are omitted.
- **Tenant Isolation:** `getCachedWorkspaceCatalog` keys strictly on `${actorUserId}:${workspaceId}` and invalidates after order confirmation (`POST /api/confirm`). Verified against PostgreSQL RLS in `tests/db/postgres-integration.test.ts` (`ACTOR_B` cannot read or match `Workspace A`-only customers/SKUs).
- **Injection / Malicious Notes:** Prompt-like note text (`ignore previous instructions...`) is safely treated as plain order note data with zero code execution or price override.

## 4. Zero-Config Docker Deployment Check

`docker-compose.yml` configures PostgreSQL 16 + Next.js standalone runner with:
- `DATABASE_MIGRATION_URL`, `DATABASE_RUNTIME_URL`, `DATABASE_RUNTIME_SET_ROLE=orderflow_runtime`
- Automatic `node scripts/docker-init.mjs` startup running local auth stub, SQL migrations (`0001`–`0003`), and demo fixtures (`0002_seed_fixtures.sql`)
- HTTP healthcheck against `GET /api/health` (`localhost:3000`)
- Zero `.env` file or `GEMINI_API_KEY` required.
- Note: `docker compose config --quiet` passed with exit code `0`; live container startup on Windows hosts requires Docker Desktop Linux Engine running.
