# OrderFlow · Implementation roadmap
Planning assumption: three students familiar with TypeScript, a seeded FMCG catalogue and one rehearsal machine. Use a 12-hour elapsed build window with parallel work. Re-estimate after the first live dictation and database transaction. Public Scaler Round 2 lists 29 Nov 2026 for submission. Verify the actual dashboard brief and deadline for the team's event before counting this as an eligible entry. [Organizer](https://hackos.scaler.com/wispr/)

## Stage A · Deliver one basket end to end
| Elapsed time | Owner / dependency | Deliverable and exit evidence |
|---|---|---|
| 0–1 h | All | Read the round brief, identify the problem fit and evidence rules. Test installed Flow in a native text field, a real Gemini extraction and a database connection. Record device, language setting and account quotas. |
| 1–3 h | Data lead | Apply schema, seed two test workspaces, provision demo login, validate read isolation. Print fixture prices and verify opening balances. |
| 1–4 h | Intelligence lead | Lock extraction schema and small multilingual corpus. Implement exact/alias resolution, unit validation, date anchoring and fuzzy suggestions. Demonstrate collision on “Coke 750”. |
| 1–4 h | UI lead | Build capture, line picker, review and saved views against fixed response fixtures. Dictate one complete order and a targeted correction via Flow. |
| 3–6 h | Data lead, after seed | Implement preview, signed token and atomic confirm. Prove two competing sales cannot oversell and a replay returns one ID. |
| 4–7 h | UI + intelligence | Connect extraction and preview. Correct one row, keep another, show verified price and address. Prove manual recovery from extraction timeout. |
| 6–9 h | All, after transaction gate | Connect confirm, history, print and copy. Deploy isolated demo. Walk the golden order from utterance to stock reconciliation. |
| 9–11 h | Test owner rotated across team | Run [release checks](TESTING.md) against the deployed build. Save evidence of live Wispr use, cross-tenant denial and retry after response loss. |
| 11–12 h | Presenter + second operator | Reset only the dedicated synthetic workspace. Rehearse once from a clean login. Package evidence, limitations and round deliverables according to organizer instructions. |

**Critical path.** Real dictation → validated extraction → review → transactional confirmation → saved outputs. A data lead can demonstrate confirmation against fixture proposals even while extraction is being developed. Never present fixture playback as live voice use. Dictate implementation prompts with Flow where the event requires building by voice.

**Cut order under pressure.** Drop OF-08 examples, extra dashboard metrics and OF-07 standalone browsing first. Preserve the inline customer/SKU pickers, ambiguity review, multilingual golden cases, history and stock safeguards. If the model quota fails, debug with fixtures and resume the end-to-end live gate when available. If the installed Flow client fails, resolve setup and quota on the rehearsal device or use a second prepared supported device. A manual-only recording leaves the primary gate open.

**Hackathon qualification scope (Stage A MVP — Complete).** Keep Stage B/C (ERP connectors, outbound WhatsApp/SMS, tax invoicing, multi-warehouse, bulk catalogue import) out of scope. Delivered Stage A (`OF-01`–`OF-07`), credential-free Local Intelligent Engine fallback, expanded 23-product multilingual Kirana catalogue, dynamic workspace-isolated customer creation with duplicate prevention, intelligent unit conversion & in-line resolution, and modern accessible alert styling. Ensure the public GitHub repository stays under 10 MB (excluding `node_modules`, `.next`, `.env`, and test artifacts), starts via `docker compose up` (`db` + `app`), and serves the main OrderFlow screens without requiring external credentials or a `.env` file (via local PostgreSQL + `LOCAL_DEMO_OPERATOR` fallback when Supabase env vars are absent), while keeping Wispr Flow dictation into native editable fields central.

## Rehearsal script
Start at 30 classic bottles and 50 soap packs. Dictate the Sharma Traders basket in [App flow](APP_FLOW.md). Show the operator choosing the classic variant, correcting by voice, reviewing ₹161.50, confirming and copying the draft. Open history and print preview. Verify stock now reads 28 and 47. Show a shortage without a second sale. Capture a short screen recording with the real Flow indicator and operator permission, hiding credentials. Keep a dated backup rehearsal clearly marked as recorded.

## Stage B · Conditions for a real pilot
Pilot only after operators demonstrate repeat use and time savings with their own vocabulary. Add governed catalogue import with dry-run validation, member invitations and roles, audited stock adjustments, cancellation and compensating movements, backups with a restore drill, privacy/retention controls, deployment alerts and per-workspace quotas. Add regional language support one evaluated corpus at a time. Exit when a pilot owner can reconcile a week of orders and restore an isolated workspace with zero unexplained stock variance.

## Stage C · Evidence before expansion
Prioritize an ERP connector only after paired observations show duplicate entry is the adoption blocker. Add outbound messaging after consent, recipient selection and delivery/retry requirements are validated. Evaluate tax invoicing separately with domain expertise. Multi-warehouse, forecasting, payment collection and offline sync each require a specific customer need and their own design review. [Product decision criteria](PRD.md).
