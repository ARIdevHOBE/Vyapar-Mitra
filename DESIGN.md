# OrderFlow · Interface and interaction design
Design for a clerk who can hear the customer waiting. The first meaningful action is dictating an order. The most important review task is spotting the wrong customer, pack, quantity or delivery date before stock changes.

## Layout and navigation
Use a persistent desktop navigation rail for Home, New order, Orders, Catalogue and Customers. Keep workspace name and sign-out accessible. At widths below 768 px switch to a compact menu, one-column panels and a full-width primary action. At 1024 px and above show editable lines on the left and the customer, delivery and summary on the right. Align totals to the end of the numeric column. Limit reading width to 72 characters and workspace width to 1200 px.

| View | First focus and order of information | Action placement |
|---|---|---|
| Capture | Heading, labelled Order instruction field, visible Flow shortcut guidance, editable transcript | Review order below field. Put manual entry and setup help beside it as secondary links. |
| Clarification | Issue summary links to affected rows. Row includes original mention, proposed item, SKU, size, unit and available balance. | Radio choices and Search catalogue inline. Correction field labelled with target row. |
| Review | Customer and locality, lines, expected stock deduction, delivery date/address, subtotal, discount, total | Confirm order adjacent to total. On narrow screens keep amount and action visible without covering the final row. |
| Saved | Confirmed heading, selectable order reference, date, customer and immutable lines | Print order and Copy confirmation. New order starts a separate basket. |
| Lists | Descriptive heading, search, result count, list and pagination | Use a labelled next-page action. Preserve focus after data loads. |

## Visual system
Use system UI with locally available Devanagari fallback (Nirmala UI on Windows). Body 16 px/1.5, labels 14 px/1.45, screen titles 28 px/1.25. Use tabular numerals for amounts. Use a 4 px spacing grid, 16 px form gaps, 24 px section gaps, 8 px corner radius. Page #F7F8FA, surface #FFFFFF, text #17212B, secondary text #475569, primary #075E54 with white text, danger #9B1C1C, focus #1D4ED8. Show a 3 px focus outline with a visible offset. Verify contrast in actual states and keep error icons paired with words.

Native textarea, labelled inputs, buttons, radio lists and semantic tables are preferred. On a phone use item cards with explicit unit and amount labels. Keep SKU in a separate label so a long Hindi product name can wrap. Render prices with INR formatting and two decimals. Render dates with month names and display the workspace timezone beside the delivery section.

## State and copy contracts
- Initial hint reads “Place the cursor here, then use your Wispr Flow shortcut.” Setup opens instructions and returns focus to the same field. The page cannot observe recording or guarantee who inserted the text.
- Parsing state reads “Finding customer and products…” with a polite status announcement. A triangle icon and “Choose a variant” identify unresolved lines. Retain the user's words beside both options.
- For short stock, say “12 bottles available. You requested 15.” Keep the quantity input and unit adjacent. Show an explanation for unavailable confirmation and focus the issue on activation of its link.
- Stale price message names old and new amounts. Return focus to the changed row, then let the operator review the new total. An uncertain save says “Checking whether this order was saved.” Offer Retry and View history.
- No history shows “Your first confirmed order will appear here.” Empty search offers Clear search. Errors keep input values. Avoid transient toasts as the only place to read an error or reference.

## Accessibility and print acceptance
Tab through capture, the first unresolved row, corrections and confirmation. Enter inside multiline fields creates a newline. Use screen-reader labels for repeated controls such as “Quantity for Classic Cola 750 ml”. Announce updated totals once after recalculation, preserve focus on unrelated rows, and restore focus when a dialog closes. Target 44 × 44 px touch controls, normal text contrast of at least 4.5:1, usable layout at 200% zoom and 320 CSS px reflow. Respect reduced motion. Test real keyboard, screen reader and Hindi rendering. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

Print an A4 portrait Sales order with repeating table headers, intact item rows and a final totals block kept together. Hide app navigation, buttons, stock counts and raw speech. Include customer-facing delivery information, order reference and workspace. Test print preview for one and twenty lines and one long address. The same persisted amounts feed print, receipt and clipboard. [Order flow](APP_FLOW.md) · [test matrix](TESTING.md).
