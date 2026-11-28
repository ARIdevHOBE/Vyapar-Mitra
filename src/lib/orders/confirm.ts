import type { PoolClient } from 'pg';
import { AppError } from '@/lib/errors';
import { computeOrderTotals } from '@/lib/money';
import type { SavedOrderLineSnapshot, SavedOrderSnapshot } from './formatters';
import {
  computeReviewedDigest,
  verifySignedPreviewToken,
  type ReviewedOrderContent,
} from './token';

export async function loadSavedOrderById(
  client: PoolClient,
  workspaceId: string,
  orderId: string,
): Promise<SavedOrderSnapshot | null> {
  const orderRes = await client.query<{
    id: string;
    workspace_id: string;
    workspace_name: string;
    draft_id: string;
    reviewed_digest: string;
    created_by: string;
    created_at: Date;
    customer_id: string;
    customer_name: string;
    customer_locality: string;
    delivery_date: Date | string | null;
    time_instruction: string | null;
    delivery_address: string | null;
    notes: string | null;
    discount_bps: number;
    gross_paise: string;
    discount_paise: string;
    total_paise: string;
  }>(
    `SELECT o.id, o.workspace_id, w.name AS workspace_name, o.draft_id, o.reviewed_digest,
            o.created_by, o.created_at, o.customer_id, o.customer_name, o.customer_locality,
            o.delivery_date::text AS delivery_date, o.time_instruction, o.delivery_address,
            o.notes, o.discount_bps, o.gross_paise::text, o.discount_paise::text, o.total_paise::text
     FROM orderflow.orders o
     JOIN orderflow.workspaces w ON w.id = o.workspace_id
     WHERE o.workspace_id = $1 AND o.id = $2
     LIMIT 1`,
    [workspaceId, orderId],
  );

  const row = orderRes.rows[0];
  if (!row) return null;

  const linesRes = await client.query<{
    id: string;
    position: number;
    product_id: string;
    sku: string;
    name: string;
    variant_label: string;
    sell_unit: string;
    quantity: number;
    unit_price_paise: string;
    gross_paise: string;
    discount_paise: string;
    net_paise: string;
  }>(
    `SELECT id, position, product_id, sku, name, variant_label, sell_unit, quantity,
            unit_price_paise::text, gross_paise::text, discount_paise::text, net_paise::text
     FROM orderflow.order_lines
     WHERE workspace_id = $1 AND order_id = $2
     ORDER BY position ASC`,
    [workspaceId, orderId],
  );

  const lines: SavedOrderLineSnapshot[] = linesRes.rows.map((l) => ({
    id: l.id,
    position: l.position,
    productId: l.product_id,
    sku: l.sku,
    name: l.name,
    variantLabel: l.variant_label,
    sellUnit: l.sell_unit,
    quantity: l.quantity,
    unitPricePaise: l.unit_price_paise,
    grossPaise: l.gross_paise,
    discountPaise: l.discount_paise,
    netPaise: l.net_paise,
  }));

  return {
    id: row.id,
    workspaceId: row.workspace_id,
    workspaceName: row.workspace_name,
    draftId: row.draft_id,
    reviewedDigest: row.reviewed_digest,
    createdBy: row.created_by,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerLocality: row.customer_locality,
    deliveryDate: row.delivery_date ? String(row.delivery_date).slice(0, 10) : null,
    timeInstruction: row.time_instruction,
    deliveryAddress: row.delivery_address,
    notes: row.notes,
    discountBps: row.discount_bps,
    grossPaise: row.gross_paise,
    discountPaise: row.discount_paise,
    totalPaise: row.total_paise,
    lines,
  };
}

export interface ConfirmOrderResult {
  status: 200 | 201;
  replayed: boolean;
  order: SavedOrderSnapshot;
}

/**
 * Atomically confirms a reviewed sales order inside a single PostgreSQL transaction.
 * Follows ARCHITECTURE.md Confirmation sequence strictly:
 * 1. Verify signature & actor/workspace binding
 * 2. Acquire transaction-scoped advisory lock on (workspaceId, draftId)
 * 3. Recover matching existing order on replay (even if token expired) or conflict on digest mismatch
 * 4. Validate expiry for new order; lock customer -> products -> stock in SKU order
 * 5. Revalidate terms, recompute digest, deduct stock, insert header + lines + movements
 */
export async function confirmOrderTransaction(
  client: PoolClient,
  params: {
    token: string;
    actorId: string;
    workspaceId: string;
    now?: Date;
    signingOverride?: { secret: string; keyId: string };
    /** Test-only hook invoked after inserting order header to verify rollback atomicity. */
    onAfterHeaderInsert?: () => Promise<void> | void;
  },
): Promise<ConfirmOrderResult> {
  const { token, actorId, workspaceId, now = new Date(), signingOverride, onAfterHeaderInsert } =
    params;

  const { payload, isExpired } = verifySignedPreviewToken(
    token,
    actorId,
    workspaceId,
    now,
    signingOverride,
  );
  const { content, reviewedDigest } = payload;

  // 2. Transaction-scoped advisory lock on (workspaceId, draftId)
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`, [
    workspaceId,
    content.draftId,
  ]);

  const existingRes = await client.query<{
    id: string;
    reviewed_digest: string;
  }>(
    `SELECT id, reviewed_digest
     FROM orderflow.orders
     WHERE workspace_id = $1 AND draft_id = $2
     LIMIT 1`,
    [workspaceId, content.draftId],
  );

  const existing = existingRes.rows[0];
  if (existing) {
    if (existing.reviewed_digest === reviewedDigest) {
      const saved = await loadSavedOrderById(client, workspaceId, existing.id);
      if (!saved) {
        throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Failed loading confirmed order.');
      }
      return { status: 200, replayed: true, order: saved };
    }

    throw new AppError(
      409,
      'CONFLICT_DRAFT',
      'This draft was already confirmed with different items or quantities.',
      { existingOrderId: existing.id },
    );
  }

  // 3. New order: reject expired token
  if (isExpired) {
    throw new AppError(
      410,
      'PREVIEW_EXPIRED',
      'Preview quote expired after 10 minutes. Review the order again before confirming.',
    );
  }

  // Acquire shared row locks on customer -> products (sorted by SKU) via membership-verified helper
  const productIds = content.lines.map((l) => l.productId);
  await client.query(`SELECT orderflow.lock_order_refs($1, $2, $3::uuid[])`, [
    workspaceId,
    content.customer.id,
    productIds,
  ]);

  // Read locked customer under runtime RLS
  const custRes = await client.query<{
    id: string;
    name: string;
    locality: string;
    discount_bps: number;
    active: boolean;
  }>(
    `SELECT id, name, locality, discount_bps, active
     FROM orderflow.customers
     WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, content.customer.id],
  );
  const lockedCustomer = custRes.rows[0];
  if (!lockedCustomer || !lockedCustomer.active) {
    throw new AppError(
      409,
      'STALE_REVIEW',
      'Customer is no longer active. Review the order again.',
      { field: 'customer' },
    );
  }

  // Read locked products in sorted SKU order under runtime RLS
  const prodRes = await client.query<{
    id: string;
    sku: string;
    name: string;
    variant_label: string;
    sell_unit: string;
    unit_price_paise: string;
    active: boolean;
  }>(
    `SELECT id, sku, name, variant_label, sell_unit, unit_price_paise::text, active
     FROM orderflow.products
     WHERE workspace_id = $1 AND id = ANY($2::uuid[])
     ORDER BY sku ASC, id ASC`,
    [workspaceId, productIds],
  );

  const lockedProductMap = new Map(prodRes.rows.map((p) => [p.id, p]));
  if (lockedProductMap.size !== content.lines.length) {
    throw new AppError(
      409,
      'STALE_REVIEW',
      'One or more products are missing or duplicated. Review the order again.',
      { field: 'lines' },
    );
  }

  // Lock stock in the same sorted SKU order
  const stockRes = await client.query<{
    product_id: string;
    on_hand: number;
  }>(
    `SELECT s.product_id, s.on_hand
     FROM orderflow.stock s
     JOIN orderflow.products p
       ON p.workspace_id = s.workspace_id AND p.id = s.product_id
     WHERE s.workspace_id = $1 AND s.product_id = ANY($2::uuid[])
     ORDER BY p.sku ASC, p.id ASC
     FOR UPDATE OF s`,
    [workspaceId, productIds],
  );

  const lockedStockMap = new Map(stockRes.rows.map((s) => [s.product_id, s.on_hand]));

  // Revalidate active flags, stock sufficiency, and recompute digest from locked records
  const lockedDiscountBps = content.discountRequested ? lockedCustomer.discount_bps : 0;

  for (let i = 0; i < content.lines.length; i += 1) {
    const line = content.lines[i]!;
    const prod = lockedProductMap.get(line.productId);
    if (!prod || !prod.active) {
      throw new AppError(
        409,
        'STALE_REVIEW',
        `Product ${line.sku} is no longer active. Review the order again.`,
        { lineIndex: i },
      );
    }

    const onHand = lockedStockMap.get(line.productId);
    if (onHand === undefined) {
      throw new AppError(
        409,
        'STALE_REVIEW',
        `Stock balance missing for ${prod.name}. Review the order again.`,
        { lineIndex: i },
      );
    }

    if (line.quantity > onHand) {
      throw new AppError(
        409,
        'STALE_REVIEW',
        `${onHand} ${prod.sell_unit}s available for ${prod.name}. You requested ${line.quantity}.`,
        { lineIndex: i },
      );
    }
  }

  const lockedTotals = computeOrderTotals(
    content.lines.map((l) => ({
      quantity: l.quantity,
      unitPricePaise: BigInt(lockedProductMap.get(l.productId)!.unit_price_paise),
    })),
    lockedDiscountBps,
  );

  const lockedContent: ReviewedOrderContent = {
    version: 1,
    workspaceId,
    draftId: content.draftId,
    customer: {
      id: lockedCustomer.id,
      name: lockedCustomer.name,
      locality: lockedCustomer.locality,
    },
    deliveryDate: content.deliveryDate,
    timeInstruction: content.timeInstruction,
    deliveryAddress: content.deliveryAddress,
    notes: content.notes,
    discountRequested: content.discountRequested,
    discountBps: lockedDiscountBps,
    grossPaise: lockedTotals.grossPaise.toString(),
    discountPaise: lockedTotals.discountPaise.toString(),
    totalPaise: lockedTotals.totalPaise.toString(),
    lines: content.lines.map((l, idx) => {
      const prod = lockedProductMap.get(l.productId)!;
      const calc = lockedTotals.lines[idx]!;
      return {
        position: idx + 1,
        productId: prod.id,
        sku: prod.sku,
        name: prod.name,
        variantLabel: prod.variant_label,
        sellUnit: prod.sell_unit,
        quantity: l.quantity,
        unitPricePaise: prod.unit_price_paise,
        grossPaise: calc.grossPaise.toString(),
        discountPaise: calc.discountPaise.toString(),
        netPaise: calc.netPaise.toString(),
      };
    }),
  };

  const lockedDigest = computeReviewedDigest(lockedContent);
  if (lockedDigest !== reviewedDigest) {
    throw new AppError(
      409,
      'STALE_REVIEW',
      'Catalogue price or customer discount changed since preview. Review the updated totals before confirming.',
    );
  }

  // 4. Insert order header, lines, movements, and decrement stock atomically
  const insertOrderRes = await client.query<{ id: string }>(
    `INSERT INTO orderflow.orders (
       workspace_id, draft_id, reviewed_digest, created_by,
       customer_id, customer_name, customer_locality,
       delivery_date, time_instruction, delivery_address, notes,
       discount_bps, gross_paise, discount_paise, total_paise
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, $11, $12, $13::bigint, $14::bigint, $15::bigint)
     RETURNING id`,
    [
      workspaceId,
      lockedContent.draftId,
      reviewedDigest,
      actorId,
      lockedContent.customer.id,
      lockedContent.customer.name,
      lockedContent.customer.locality,
      lockedContent.deliveryDate,
      lockedContent.timeInstruction,
      lockedContent.deliveryAddress,
      lockedContent.notes,
      lockedContent.discountBps,
      lockedContent.grossPaise,
      lockedContent.discountPaise,
      lockedContent.totalPaise,
    ],
  );
  const orderId = insertOrderRes.rows[0]!.id;

  if (onAfterHeaderInsert) {
    await onAfterHeaderInsert();
  }

  for (const line of lockedContent.lines) {
    const insertLineRes = await client.query<{ id: string }>(
      `INSERT INTO orderflow.order_lines (
         workspace_id, order_id, position, product_id, sku, name,
         variant_label, sell_unit, quantity, unit_price_paise,
         gross_paise, discount_paise, net_paise
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::bigint, $11::bigint, $12::bigint, $13::bigint)
       RETURNING id`,
      [
        workspaceId,
        orderId,
        line.position,
        line.productId,
        line.sku,
        line.name,
        line.variantLabel,
        line.sellUnit,
        line.quantity,
        line.unitPricePaise,
        line.grossPaise,
        line.discountPaise,
        line.netPaise,
      ],
    );
    const orderLineId = insertLineRes.rows[0]!.id;

    await client.query(
      `INSERT INTO orderflow.stock_movements (workspace_id, order_line_id, product_id, delta)
       VALUES ($1, $2, $3, $4)`,
      [workspaceId, orderLineId, line.productId, -line.quantity],
    );

    await client.query(
      `UPDATE orderflow.stock
       SET on_hand = on_hand - $3, updated_at = now()
       WHERE workspace_id = $1 AND product_id = $2`,
      [workspaceId, line.productId, line.quantity],
    );
  }

  const saved = await loadSavedOrderById(client, workspaceId, orderId);
  if (!saved) {
    throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Confirmed order could not be reloaded.');
  }

  return { status: 201, replayed: false, order: saved };
}
