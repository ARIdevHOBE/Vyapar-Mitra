import { formatDeliveryDateDisplay } from '@/lib/dates';
import { formatInrPaise, parsePaise } from '@/lib/money';

export interface SavedOrderLineSnapshot {
  id: string;
  position: number;
  productId: string;
  sku: string;
  name: string;
  variantLabel: string;
  sellUnit: string;
  quantity: number;
  unitPricePaise: string;
  grossPaise: string;
  discountPaise: string;
  netPaise: string;
}

export interface SavedOrderSnapshot {
  id: string;
  workspaceId: string;
  workspaceName: string;
  draftId: string;
  reviewedDigest: string;
  createdBy: string;
  createdAt: string;
  customerId: string;
  customerName: string;
  customerLocality: string;
  deliveryDate: string | null;
  timeInstruction: string | null;
  deliveryAddress: string | null;
  notes: string | null;
  discountBps: number;
  grossPaise: string;
  discountPaise: string;
  totalPaise: string;
  lines: SavedOrderLineSnapshot[];
}

function pluralizeUnit(sellUnit: string, quantity: number): string {
  if (quantity === 1) return sellUnit;
  if (sellUnit.endsWith('s')) return sellUnit;
  return `${sellUnit}s`;
}

function formatNaturalJoin(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

/**
 * Generates deterministic English customer confirmation text from a saved order snapshot.
 * Authority: APP_FLOW.md ("Customer output")
 */
export function formatCustomerConfirmationText(order: SavedOrderSnapshot): string {
  const linePhrases = order.lines
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((line) => `${line.quantity} ${pluralizeUnit(line.sellUnit, line.quantity)} ${line.name}`);

  const linesJoined = formatNaturalJoin(linePhrases);
  const totalFormatted = formatInrPaise(order.totalPaise);
  const discountPaise = parsePaise(order.discountPaise);
  const discountClause =
    discountPaise > 0n ? ` after ${formatInrPaise(discountPaise)} discount` : '';

  const deliveryParts: string[] = [];
  if (order.deliveryDate) {
    deliveryParts.push(formatDeliveryDateDisplay(order.deliveryDate, false));
  }
  if (order.timeInstruction) {
    deliveryParts.push(order.timeInstruction);
  }
  if (order.deliveryAddress) {
    deliveryParts.push(`at ${order.deliveryAddress}`);
  }

  const deliverySentence =
    deliveryParts.length > 0 ? ` Delivery ${deliveryParts.join(' ')}.` : '';

  return `${order.customerName}, order ${order.id} is confirmed: ${linesJoined}. Total ${totalFormatted}${discountClause}.${deliverySentence}`;
}

export function formatOrderTimestampKolkata(isoTimestamp: string): string {
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return isoTimestamp;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}
