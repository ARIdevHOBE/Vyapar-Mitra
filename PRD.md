# OrderFlow · Product requirements
**Speak an Order. Run a Business.** | Hackathon baseline | 28 November 2026

A distributor's counter clerk should be able to dictate what a shop ordered, settle a pack-size question, and hand over a priced order summary while the customer is still present. The business record starts at confirmation. A draft can be edited or discarded without affecting stock.

## Who needs this, and when?
The first operator is a Hindi/English-speaking FMCG wholesaler with an existing SKU list, one stockroom and repeat customers. At the counter or after a call, the operator repeats the order into Wispr Flow. The buyer receives a summary from the operator. The warehouse uses the saved order as a picking reference. Field representatives and multi-branch managers are later users. Call recording and reading private chats are outside the intake workflow.

**Evidence.** Tally's documented workflow asks a user to identify a party, select items, allocate quantities and dates, verify rates and save a voucher. It gives a concrete baseline for measuring entry work. India's MSME TEAM initiative explicitly funds catalogue preparation and onboarding. A clean catalogue is a real implementation cost. Neither source measures demand for voice orders. [Tally sales orders](https://help.tallysolutions.com/tally-prime/sales-process/sales-order-tally/) · [Ministry of MSME](https://ramp.msme.gov.in/ramp/RAMP-initiative/msme-team-initiative/msme-team-initiative)

## Competitive position
| Alternative | Where it already serves the buyer | Buying question for the pilot |
|---|---|---|
| Vyapar | Billing, inventory, accounting, mobile and desktop [Product](https://vyaparapp.in/) | Does dictation save enough time if the merchant must still enter a bill? |
| myBillBook | GST billing, stock, reminders and payment collection [Product](https://mybillbook.in/) | Is adding an order tool worth a second subscription? |
| TallyPrime | Customer, quantities, agreed rates, delivery and fulfilment [Order workflow](https://help.tallysolutions.com/tally-prime/sales-process/sales-order-tally/) | Can the operator avoid double entry? Test export demand before building a connector. |
| Zoho Inventory | Sales orders, variants, warehouses and automation with tiered plans [Plans](https://www.zoho.com/in/inventory/pricing/) | Can a smaller team complete its first order faster? |
| Bizom and FieldAssist | Field sales and distribution platforms [Bizom](https://bizom.com/sales-force-automation/) · [FieldAssist](https://www.fieldassist.com/) | Do distributor teams need route and outlet workflows before they can adopt? |
| Wispr in an existing billing form | Cross-app text entry already available [Wispr](https://wisprflow.ai/developers) | Does resolving a whole basket save more effort than dictating each field? |

The demonstrable difference is the whole-basket review against real stock, including a spoken correction that preserves other lines. Competitor voice accuracy, Hindi coverage, setup time and comparable India seat prices remain unmeasured. Run the same three-line basket in the merchant's current tool, using their actual plan and operator, before claiming an advantage.

## Release scope and acceptance
| ID | Priority | Operator outcome and acceptance |
|---|---|---|
| OF-01 | Must | Sign into a pre-provisioned workspace. Dictate into an editable field using installed Wispr Flow. Submit only on Review. |
| OF-02 | Must | Extract customer, lines, quantities, selling units and delivery phrases in English, Hindi or Hinglish. Preserve unresolved mentions. |
| OF-03 | Must | Resolve against seeded customers, aliases and variants. Choose between ambiguous SKUs. Correct one line by voice or keyboard. |
| OF-04 | Must | Review current stock, catalogue prices, authorized usual discount, line totals and delivery details. A blocking issue disables confirmation. |
| OF-05 | Must | Confirm once. Commit a sales order and deduct stock together. Replaying the request returns the same order. |
| OF-06 | Must | Reopen a saved order in history, print/save its summary as PDF, and copy a customer confirmation draft. Operator controls sending. |
| OF-07 | Should | Opening dashboard shows today's confirmed count and recent orders. Read-only catalogue and customer search support lookup. |
| OF-08 | Could | Add quick examples or per-workspace onboarding hints after core tests pass. |
| OF-09 | Outside MVP | Production V1 adds invitations, roles, CSV import, stock adjustments with audit, cancellation with reversal, settings and reports. Later evaluate ERP/GST invoicing, WhatsApp delivery, payments, multi-warehouse and offline sync. |

MVP trade terms are INR, a single integer selling unit per SKU, fixed catalogue prices, one customer discount applied on request and one delivery destination per order. The document is a sales order. Tax calculation, credit limits, pack conversions and fulfilment status require separate product decisions.

## Validation and commercial decision
**Hypotheses.** Repeat customers use stable nicknames. Order entry occupies enough time to justify a workspace subscription. Noise, switching scripts, stale inventory, microphone permissions and reviewing errors may eliminate the gain. Start with two distributors with maintained catalogues. Observe five paired orders per operator in alternating method order. Include one ambiguous item, one stock shortage and a quiet/noisy comparison. Obtain consent and use synthetic replacements for customer details.

Measure time from receiving the instruction to correct saved order, confirmed field errors, clarification turns, setup minutes and operator preference. Proposed pilot gate is at least 25% lower median completion time with no increase in incorrect confirmed lines. Report the paired samples and failures. Treat this small pilot as directional. Ask the buyer to choose a paid pilot against their current invoice and quantify net monthly value as minutes saved per order × monthly volume × labour cost per minute minus software, onboarding and duplicate-entry costs. Seek a paid commitment before forecasting revenue. A demand signal in FMCG does not establish a fit for rods sold by weight or garments with size grids.

**Dependencies.** Existing Flow install, online extraction, seeded records and access to the event brief. The public Scaler × Wispr event is a plausible match. Its Round 2 has a common problem statement. Organizer confirmation of this project's eligibility and round-specific evidence remains pending. See [technical verification](TRD.md), [delivery plan](PHASES.md) and [acceptance tests](TESTING.md).
