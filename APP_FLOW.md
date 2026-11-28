# OrderFlow · Operator journeys
The primary journey starts with the operator repeating a buyer's order into Wispr Flow. Stage A assumes a signed-in operator at a Windows counter terminal with Chrome, network access and a seeded workspace. See [setup and request contracts](TRD.md).

## Navigation
| Screen | Entry and exit | Information and actions |
|---|---|---|
| Sign in | Protected URL redirects here. Successful authentication returns to the requested local screen. | Pre-provisioned email/password. Show generic invalid-credentials error. |
| Home | First screen after ordinary sign-in | Workspace name, New order, today's count, recent orders. Empty workspace history links to New order. |
| New order | Home or global action | Dedicated Order instruction textarea, Wispr setup help, Review order, manual field entry. |
| Review | Submit from capture, resolve an issue or edit a line | Customer, SKU variants, stock, units, quantities, delivery, discount and totals. Confirm appears once every blocker clears. |
| Order detail | Confirm success or select a history row | Reference, timestamp, snapshot, Print order and Copy confirmation. |
| Orders / Catalogue / Customers | Main navigation | Paginated history and read-only master search. Search by name or SKU where applicable. Back returns to the previous list position. |

## A complete order
1. Choose New order. Focus Order instruction and use the installed Flow shortcut. Say “Sharma Traders, two bottles of Coke 750 and three packs of neem sabun. Usual discount. Deliver tomorrow before ten AM.”
2. Inspect the inserted text and choose Review order. The server extracts two lines. Soap matches uniquely. Coke needs a variant. The screen shows Classic Cola 750 ml and Zero Cola 750 ml with SKU and sell unit.
3. Select the cola row and dictate “classic 750” in its correction field, or choose Classic Cola. Preserve the soap line. Bind the proposed replacement to the selected row and retain quantity and unit when omitted. Show the updated line.
4. Review 2 × ₹40 and 3 × ₹30, ₹8.50 usual discount and ₹161.50 order total. Show the actual local delivery date, “before 10 AM” and the stored destination. For intake on 28 Nov 2026 the date is 29 Nov 2026. The operator may edit the destination before confirming.
5. Choose Confirm order. Disable repeat activation while awaiting a response. On success announce the order reference and show Print order and Copy confirmation. History contains one order. Returning to Home starts a fresh draft only when New order is chosen.

## Draft state and recovery
| Current state | Trigger | Next state and visible result |
|---|---|---|
| Editing | Submit nonblank instruction | Extracting. Preserve text, show progress. Empty input stays focused. |
| Extracting | Ambiguous, missing, insufficient or incompatible | Needs review. Focus the first issue. Keep all other rows. |
| Extracting / Needs review | Valid server preview | Ready. Display verified total and stock. |
| Ready | Any change | Needs review. Drop old token and refresh preview. |
| Ready | Explicit confirm | Saving. Speech such as “confirm now” cannot activate the control. |
| Saving | Stale terms, insufficient stock or expired quote | Needs review. Show changed fields and require a fresh confirmation. |
| Saving | Connection lost | Outcome unknown. Offer Retry with same token and View history. |
| Saving | Confirmed or replayed | Saved. Navigate to the same order detail. |
| Any unsaved draft | Discard or leave | Ask once before abandoning edits. Refresh/closing the tab can lose the draft. |
| Editing or Needs review | Auth expires | Request sign-in. Restore in-memory edits only for the same actor and workspace if the tab survives. Otherwise start fresh. |

## Clarification and exception paths
- “Which Gupta Stores?” Show East Market and West Market. A new customer requires catalogue maintenance outside the demo. Keep the basket.
- “Only 12 bottles are available.” Offer change quantity, choose another SKU or remove row. An operator explicitly decides on the new quantity.
- “Two boxes of soap.” Ask for the quantity in packs. A case size inferred from speech cannot change the catalogue unit.
- A follow-up with multiple possible targets opens the row picker before applying a change. Add requires a new distinct product. Remove explicitly identifies a row. Removing the last row returns to an incomplete review.
- Requests to send a message, cancel a saved order, check shipment tracking or change a product price receive a short explanation and a return to the draft. Order status is available as a read-only saved order in history.
- If Flow inserts nothing, check focus, OS permissions, quota and the configured shortcut. Keep the field editable. If model extraction fails, retain the words and offer retry or manual customer/SKU selection. The live voice acceptance test still requires actual Flow dictation.

## Customer output
From the saved fixture order, render a printable Sales order with workspace, customer, reference, confirmed time, delivery instruction, line quantities and verified totals. Generate the copyable text deterministically in English, e.g. “Sharma Traders, order [saved reference] is confirmed: 2 bottles Classic Cola 750 ml and 3 packs Neem Soap 100 g. Total ₹161.50 after ₹8.50 discount. Delivery 29 Nov before 10 AM.” Substitute only saved values and omit absent optional terms. Clipboard denial reveals selectable text. Printing and copying can be repeated independently of stock. [Design details](DESIGN.md) · [acceptance cases](TESTING.md).
