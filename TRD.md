# OrderFlow · Technical requirements
Proposed Stage A contract, 28 November 2026. [Product scope](PRD.md) · [storage](SCHEMA.md) · [system boundaries](ARCHITECTURE.md).

## Wispr Flow evidence and implementation decision
| Question | Official evidence checked 28 November 2026 | Project consequence |
|---|---|---|
| How does voice reach the app? | The installed client inserts edited dictation at the cursor. Setup walks through permissions and a shortcut test. [Setup](https://docs.wisprflow.ai/articles/3152211871-setup-guide) | Use a native textarea. Focus it, invoke the configured Flow shortcut, dictate, release/finish, inspect text and press Review. Repeat in the correction field. |
| Which platforms and languages? | Dictation is listed for Mac, Windows, iPhone and Android, with 100+ languages. Hindi and Hinglish are alternative language settings. [Plans and platforms](https://wisprflow.ai/pricing) · [Language settings](https://docs.wisprflow.ai/articles/3191899797-Use-Flow-with-multiple-languages) | Target Windows + Chrome for the live demo. Rehearse English, Hindi in Devanagari and Hinglish in Latin script. Vendor coverage does not establish order extraction quality. |
| Can a program integrate directly? | Official documentation describes REST and WebSocket interfaces. The quickstart requires organization approval. [API overview](https://api-docs.wisprflow.ai/introduction) · [Access requirements](https://api-docs.wisprflow.ai/quickstart) | Team access and API rates are unverified. Stage A uses the installed client. No browser audio capture, Wispr token, SDK, confidence metadata or source-detection dependency. |
| What costs or permissions affect rehearsal? | Free dictation has a weekly word limit. Paid user plans are listed separately. The client needs microphone permission and relevant OS input permissions. Cloud processing and plan/settings affect retention. [Pricing](https://wisprflow.ai/pricing) · [Setup](https://docs.wisprflow.ai/articles/3152211871-setup-guide) · [Privacy](https://docs.wisprflow.ai/articles/3467817258-security-and-compliance-faq) | Check remaining quota, network, OS shortcut and account privacy settings before rehearsal. Use fictional data. OrderFlow handles the inserted text and cannot control Flow history. |
| Does this meet event rules? | Scaler describes voice-first products, building by voice using Flow, a common Round 2 brief on 27 Nov and submission on 29 Nov 2026. [Organizer](https://hackos.scaler.com/wispr/) | Check registered dashboard for exact brief and evidence. Dictate build prompts as well as orders, capture a consented rehearsal. Product integration alone cannot establish round compliance. |

## Stack decision record
Effort is a planning estimate for students familiar with TypeScript. Use one Next.js App Router application with React, TypeScript, CSS, Node route handlers and one managed Supabase project (Auth and PostgreSQL). Deploy one Node process on Render. Use Gemini 3.5 Flash for extraction, Zod for validation, Vitest and Playwright for checks. Lock working package versions during setup.

| Choice | Alternative considered | Reason, cost and migration boundary |
|---|---|---|
| Next.js full stack | Vite React + FastAPI | Shared request types and one deploy. Medium setup. Move handlers behind an HTTP service if team ownership splits. [Route handlers](https://nextjs.org/docs/app/getting-started/route-handlers) |
| PostgreSQL + Supabase Auth | SQLite and custom sessions | Managed identity and concurrent row locks reduce bespoke work. Medium effort for policies and migrations. Standard SQL export plus explicit auth identity mapping enable migration. [Row locks](https://www.postgresql.org/docs/current/explicit-locking.html) · [Supabase Auth](https://supabase.com/docs/guides/auth) |
| Gemini structured extraction | Pattern grammar or another hosted LLM | One model handles code-mixed phrasing. Validate meaning locally. A grammar is easier to test but expensive to extend across corrections. Medium effort. Swap only the extractor after replaying the corpus. [Structured outputs](https://ai.google.dev/gemini-api/docs/structured-output) · [Model pricing](https://ai.google.dev/gemini-api/docs/pricing) |
| Exact aliases then trigram suggestions | Embeddings and vector retrieval | Transparent candidates on a small catalogue. Medium effort to curate aliases. Evaluate semantic retrieval on misses before adding infrastructure. [Postgres trigram](https://www.postgresql.org/docs/current/pgtrgm.html) |
| Browser print stylesheet | Server PDF renderer | Low effort and native script rendering. Device-dependent pagination. Add stored PDFs only if fixed layouts become necessary. [Printing](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_media_queries/Printing) |
| Render Node service | Separate serverless handlers | One process and bounded database pool simplify diagnosis. Cold starts/tier limits affect rehearsal. Standard Node build enables relocation. [Render deployment](https://render.com/docs/deploy-nextjs-app) |

## Order Intelligence Engine
Accept 1–2000 trimmed Unicode characters and at most 20 lines per basket. Keep the original text in tab memory. Normalize NFKC, whitespace, case and decimal digits for lookup. Preserve negation, script, decimal points, variant numbers and size units. Normalize known equivalents such as bori/bag only within the relevant selling unit. “Do dozen” denotes 24 pieces only for an explicitly piece-sold SKU. Ask about “two boxes” for a piece-sold SKU. “Pachaas packet” means 50 packets. “Nahi, 10 nahi, 15 packet” leaves 15 when the referenced line is clear.

**Extraction contract.** Require every field below in schema-constrained JSON. Use null for absent scalar and an empty array for absent list. Reject unknown keys, malformed types, oversized values and ungrounded numeric assertions. Evidence must be a substring of the submitted text. One model call per submitted utterance. The server supplies the active line label and existing draft context for corrections.

| Field | Type and semantics |
|---|---|
| intent | create, amend or unsupported. Multiple conflicting actions require clarification. |
| customerText, deliveryDateText, deliveryTimeText, addressText, instructions | Nullable strings, up to 240 characters each, quoted or faithfully extracted. Keep raw delivery words beside the resolved date. |
| discountRequest | none, usual or other. Other requires removal or selection of the authorized usual rate. |
| lines | Array of objects with productText, variantText, quantityText, unitText, evidence and operation (add, replace, remove). productText and evidence are strings, other textual slots may be null. In an amendment bind replace/remove to the user-selected row. |
| missing, ambiguities | Arrays of short field descriptions. Server checks all mandatory fields independently. |

Derive positive integer quantities with a bounded number-word lexicon for the supported corpus. Ask on fractions, ranges, or unknown words. Anchor relative dates once at intake in Asia/Kolkata. “Tomorrow” resolves to the next local date. For “kal” display the proposed calendar date for explicit review in future-delivery context, otherwise ask. Keep “before 10” as a deadline with AM/PM clarification when missing. A delivery request without a usable address blocks review until a stored address is selected or an explicit address is entered.

Resolve workspace-local candidates by exact SKU, exact full name, normalized full name then exact curated alias. Filter on all explicit variant/size terms. Auto-select only a unique compatible exact match. Otherwise rank up to three by trigram similarity (initial suggestion floor 0.30, descending score then SKU). Show manual search below the floor. Never auto-select fuzzy hits. Calibrate suggestion recall on held-out alias pairs and record missed correct candidates. Match customers by unique normalized name or explicit picker, with locality for collisions. Reject duplicate SKUs until quantities are merged by the operator.

## Transport and failure contract
Authenticated JSON calls, same-origin only, validate request origin and session on mutations. Generate a stable random draft UUID on New order. Draft content lives in tab memory. Treat client edits and IDs as proposals. All reads are scoped to the authenticated workspace.

| Operation | Inputs | Response and effects |
|---|---|---|
| POST /api/extract | draft ID, text, optional active row and current proposals | Validated extraction and unresolved issues. No writes to business tables. |
| POST /api/preview | draft ID, proposed lines, customer, discount request, delivery fields, original date anchor | Resolve IDs, validate stock and return issues or priced review plus server-signed token valid 10 minutes. Token binds actor, workspace, draft, reviewed content, expiry and canonical digest. |
| POST /api/confirm | signed token only, from explicit Confirm | Verify signature and caller, recover matching committed order on replay, otherwise check expiry and atomically revalidate and persist. 201 first commit, 200 replay. |
| GET /api/orders and /api/orders/{id} | optional cursor on list | Workspace history newest first, 25 per page, and immutable order snapshot. |
| GET /api/products and /api/customers | bounded search and cursor | Workspace records, up to 25 per page. |

400 invalid envelope, 401 expired login, 404 inaccessible record, 409 stale review or conflicting use of draft ID, 410 expired uncommitted preview, 422 business issues, 429 quota, 503 provider/database unavailable. Errors carry stable code, affected field or line and request ID. Retain edits on failure. A provider failure permits manual line selection and the same preview controls. Unsupported commands show the supported order workflow.

## Operating envelope
Target preview under 1 s and extraction under 8 s at p95 for 20 lines on a warm rehearsal deployment. Timeout the extractor after 12 s. Cap at 10 extraction requests per actor per minute and 100 per demo workspace per day using database counters. Output ceiling 2,048 tokens. Record elapsed time, token usage, issue counts and failure codes without prompts. Warm the demo service and test quotas before presenting. Model spend estimate = input and output tokens × respective current unit prices. At 1,000 input and 500 billable output tokens, published rates of $1.50/$9 per million imply $0.006 per extraction, excluding retries and extra thinking tokens. Budget voice seats, hosting and database separately. [Google pricing](https://ai.google.dev/gemini-api/docs/pricing) · [Render pricing](https://render.com/pricing) · [Supabase pricing](https://supabase.com/pricing)
