/**
 * Exact integer paise arithmetic and INR presentation formatting.
 * Authority: SCHEMA.md, RULES.md, TESTING.md
 */

export const MAX_UNIT_PRICE_PAISE = 100_000_000n;
export const MAX_LINE_QUANTITY = 9_999;
export const MAX_ORDER_LINES = 20;

export interface LineAmountResult {
  grossPaise: bigint;
  discountPaise: bigint;
  netPaise: bigint;
}

export interface OrderTotalsResult {
  grossPaise: bigint;
  discountPaise: bigint;
  totalPaise: bigint;
  lines: LineAmountResult[];
}

export function parsePaise(value: bigint | number | string): bigint {
  if (typeof value === 'bigint') {
    if (value < 0n) throw new RangeError('Paise amount must be nonnegative.');
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError('Paise number must be a nonnegative safe integer.');
    }
    return BigInt(value);
  }
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new RangeError('Paise string must be a base-10 nonnegative integer.');
  }
  return BigInt(trimmed);
}

/**
 * Computes exact line totals in integer paise.
 * Discount uses half-up integer rounding: floor((gross * bps + 5000) / 10000).
 */
export function computeLineAmounts(
  quantity: number,
  unitPricePaise: bigint,
  discountBps: number,
): LineAmountResult {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
    throw new RangeError(`Quantity must be an integer between 1 and ${MAX_LINE_QUANTITY}.`);
  }
  if (unitPricePaise < 0n || unitPricePaise > MAX_UNIT_PRICE_PAISE) {
    throw new RangeError(`Unit price must be between 0 and ${MAX_UNIT_PRICE_PAISE} paise.`);
  }
  if (!Number.isInteger(discountBps) || discountBps < 0 || discountBps > 10_000) {
    throw new RangeError('Discount basis points must be an integer between 0 and 10000.');
  }

  const grossPaise = BigInt(quantity) * unitPricePaise;
  const discountPaise = (grossPaise * BigInt(discountBps) + 5000n) / 10_000n;
  const netPaise = grossPaise - discountPaise;

  return { grossPaise, discountPaise, netPaise };
}

/**
 * Header totals equal the sum of rounded line amounts (SCHEMA.md).
 */
export function computeOrderTotals(
  items: ReadonlyArray<{ quantity: number; unitPricePaise: bigint }>,
  discountBps: number,
): OrderTotalsResult {
  if (items.length < 1 || items.length > MAX_ORDER_LINES) {
    throw new RangeError(`Order must contain 1 to ${MAX_ORDER_LINES} lines.`);
  }

  let grossPaise = 0n;
  let discountPaise = 0n;
  let totalPaise = 0n;
  const lines: LineAmountResult[] = [];

  for (const item of items) {
    const line = computeLineAmounts(item.quantity, item.unitPricePaise, discountBps);
    lines.push(line);
    grossPaise += line.grossPaise;
    discountPaise += line.discountPaise;
    totalPaise += line.netPaise;
  }

  return { grossPaise, discountPaise, totalPaise, lines };
}

function formatIndianGrouping(integerDigits: string): string {
  if (integerDigits.length <= 3) return integerDigits;
  const lastThree = integerDigits.slice(-3);
  const rest = integerDigits.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedRest},${lastThree}`;
}

/**
 * Formats integer paise as INR with two decimal places, e.g. 16150n -> "₹161.50".
 */
export function formatInrPaise(value: bigint | number | string): string {
  const paise = parsePaise(value);
  const rupees = paise / 100n;
  const remainder = paise % 100n;
  const rupeesFormatted = formatIndianGrouping(rupees.toString());
  const paiseFormatted = remainder.toString().padStart(2, '0');
  return `₹${rupeesFormatted}.${paiseFormatted}`;
}
