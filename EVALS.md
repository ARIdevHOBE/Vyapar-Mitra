# Local Extraction Engine Evaluation (`EVALS.md`)

Reproducible offline benchmark comparing VyaparVaani's deterministic **Local Intelligent Order Extraction Engine** against an annotated multilingual B2B distributor corpus across English, Hindi (Devanagari), Hinglish, multi-item baskets, inline corrections, ambiguities, and unsafe/irrelevant commands.

## How to Run

```bash
npx tsx scripts/eval-local-engine.ts
```

The harness runs `extractOrderWithFallback` with `GEMINI_API_KEY` unset against `applyExtractionToDraft` using synthetic workspace customers (`EVAL_CUSTOMERS`, including locality-colliding `Gupta Provision Store` entries) and products (`EVAL_PRODUCTS`, including shared/similar variants `Classic Cola 750 ml` vs `Zero Cola 750 ml`), with zero hardcoded responses or external API calls.

## Corpus Breakdown (20 Scenarios / 28 Expected Lines)

| Category | Cases | Focus |
|---|---:|---|
| `english` | 3 | Spoken quantities (`two`, `three`), delivery dates/times, usual discount |
| `hindi` | 3 | Devanagari script (`शर्मा ट्रेडर्स`, `पांच बोरी अल्ट्राटेक सीमेंट 50 kg`, `सरसों तेल`) |
| `hinglish` | 3 | Mixed Latin Hindi/English (`peti`, `bori`, `pandrah`, `kal subah 10 baje`, `cash on delivery`) |
| `multi` | 2 | 3-item baskets including size numbers followed by quantity (`UltraTech Cement 50 kg 20 bags`) |
| `correction` | 2 | Inline quantity overrides (`10 packs ... nahi 15 packs`) |
| `ambiguous` | 3 | Shared dealer names across localities (`Gupta Provision Store`), variant collision (`Coke`), unknown dealer (`Random Unlisted Agency`) |
| `edge` | 4 | Missing quantity, fractional decimal unit (`2.5`), unsupported action (`Send WhatsApp...`), irrelevant speech (`Hello how is the weather today`) |

## Measured Benchmark Metrics

Latest run (`npx tsx scripts/eval-local-engine.ts`, executed after final code changes with `GEMINI_API_KEY` unset):

| Metric | Observed Result | Notes |
|---|---:|---|
| **Dealer match accuracy** | **20 / 20 (100.0%)** | Exact, Devanagari-to-Latin, Hinglish cue & locality collision checks |
| **Product match accuracy** | **28 / 28 (100.0%)** | SKU, exact name, alias, phonetic/variant tokens, and ambiguity detection |
| **Quantity extraction accuracy** | **28 / 28 (100.0%)** | Numeric, English words, Hindi/Hinglish words, Devanagari digits, inline `nahi` corrections |
| **Unit normalization accuracy** | **28 / 28 (100.0%)** | `bottle`/`botal`/`बोतल`, `pack`/`पैक`, `bag`/`bori`/`बोरी`, `peti`/`case` compatibility flagging |
| **End-to-end full order accuracy** | **20 / 20 (100.0%)** | All dealer + line SKUs + quantities + units + unsupported classification exact |
| **Incorrect dealer auto-select rate** | **0 / 16 (0.0%)** | Zero false auto-selections across all ambiguous & unknown dealers |
| **Incorrect product auto-select rate** | **0 / 27 (0.0%)** | Zero false auto-selections across ambiguous/missing items |
| **Clarification trigger rate** | **10 / 20 (50.0%)** | Safely prompts operator for `Gupta Provision Store`, `Coke`, missing/fractional qty, incompatible unit (`peti`), unknown dealer, and irrelevant speech |
| **Average extraction latency** | **16.66 ms** (max 32.79 ms) | Pure CPU in-memory deterministic pipeline (0 external network round-trips) |

## Gemini vs Local Engine Architecture Trade-Offs

| Dimension | Gemini Primary (`gemini-3.5-flash-lite` / `flash`) | Local Intelligent Engine (`local-deterministic-v1`) |
|---|---|---|
| **External dependency** | Requires valid `GEMINI_API_KEY` & outbound HTTPS | **Zero external APIs, zero credentials, zero model downloads** |
| **Typical latency** | ~1.5–2.2 s over HTTPS (subject to 12 s timeout) | **< 60 ms deterministic local execution** |
| **Free-form / unseen phrasing** | Stronger generative handling of novel phrasing | Rule + phonetic + n-gram + edit-distance matching tuned for Indian B2B distributor orders |
| **Fallback safety** | Automatically hands off to Local Engine on timeout, auth failure, 429, network drop, or malformed/ungrounded JSON | Always available offline and in zero-config Docker Compose deployments |
