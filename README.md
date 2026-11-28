# VyaparVaani (OrderFlow)

> **Speak an Order. Run a Business.**

Multilingual (English, Hindi, Hinglish) voice-first B2B order management platform for Indian FMCG wholesalers and distributors. Operators dictate orders using **Wispr Flow** directly into native editable fields, review deterministic catalogue/customer/stock resolution, and confirm orders atomically into PostgreSQL with immutable snapshots, copyable WhatsApp-ready text, and A4 print output.

---

## Quick Start (Docker Compose — No `.env` or External Credentials Required)

```bash
git clone https://github.com/ARIdevHOBE/Vyapar-Mitra.git
cd Vyapar-Mitra
docker compose up --build
```

Once healthy:
1. Open **http://localhost:3000** in your browser.
2. The application starts in **Local Demo Mode** (`operator.a@orderflow.local` / `Bharat FMCG Wholesale (Demo)`) with a local PostgreSQL 16 database automatically migrated and seeded by `scripts/docker-init.mjs`.
3. Click **New order** (`/orders/new`) to open the Wispr Flow Order Workbench.

> **Note on Gemini extraction without `.env`:** When `GEMINI_API_KEY` is not configured, clicking **Extract order** surfaces a recoverable notice (`Order extraction service is not configured. Continue with manual entry.`), and the full order workbench—customer picker, product/variant picker, quantity/unit validation, stock checks, atomic confirmation, order history, copyable text, and A4 print—works end-to-end.

---

## Optional: Full Cloud Configuration (Supabase + Gemini)

Copy `.env.example` to `.env` and fill in your credentials to enable Supabase Auth and live Gemini structured extraction:

```bash
cp .env.example .env
```

Key variables:
- `DATABASE_MIGRATION_URL` / `DATABASE_RUNTIME_URL` — PostgreSQL connection strings
- `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` — Supabase Auth
- `GEMINI_API_KEY` / `GEMINI_MODEL` — Google Gemini structured order extraction (e.g. `gemini-3.5-flash-lite`)
- `ORDERFLOW_SIGNING_SECRET` — ≥ 32-character HMAC secret for preview confirmation tokens

---

## Wispr Flow Workflow & Stage A Demo Walkthrough

1. **Capture (`/orders/new`)**: Focus the **Order instruction** textarea and dictate with **Wispr Flow** in English, Hindi (Devanagari), or Hinglish:
   > *"Sharma Traders, two bottles of Coke 750 and three packs of neem sabun. Usual discount. Deliver tomorrow before ten AM."*
2. **Extract & Resolve**:
   - **Customer** resolves to `Sharma Traders (Park Road)` with `5%` usual discount (`500 bps`).
   - **Ambiguity collision**: `"Coke 750"` matches both `Classic Cola 750 ml` (`COLA750`, ₹40.00, stock `30`) and `Zero Cola 750 ml` (`ZERO750`, ₹45.00, stock `12`) and requires operator selection.
   - **Row voice correction**: Focus a row correction field and dictate with Wispr Flow to update quantities or items without disturbing other lines.
3. **Review & Confirm**:
   - Select `Classic Cola 750 ml`, verify **₹161.50** total (`₹170.00` gross − `₹8.50` 5% discount), and click **Confirm order**.
4. **Saved Snapshot (`/orders/[id]`)**:
   - Copy the deterministic customer confirmation summary or print an A4 slip (`Ctrl+P`).
   - Stock is automically deducted (`COLA750`: `30 → 28`, `SOAP100`: `50 → 47`).

---

## Local Development & Verification

```bash
npm install
npm run typecheck      # TypeScript check (tsc --noEmit)
npm run test:unit      # Unit & extraction contract tests (Vitest)
npm run test:db        # PostgreSQL concurrency, RLS, and reconciliation tests (requires DB)
npm run test:e2e       # Playwright E2E suite (requires DB + Supabase + Gemini)
npm run build          # Production Next.js build
```
