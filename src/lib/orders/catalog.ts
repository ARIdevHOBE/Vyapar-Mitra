import type { PoolClient } from 'pg';
import { getKolkataDateString } from '@/lib/dates';
import { scoreDealerCandidates } from '@/lib/intelligence/local/dealer-resolver';
import type { CustomerRecord, ProductRecord } from '@/lib/intelligence/resolver';
import { trigramSimilarity } from '@/lib/intelligence/trigram';
import { normalizeLookupKey } from '@/lib/normalize';
import type { SavedOrderSnapshot } from './formatters';
import { loadSavedOrderById } from './confirm';

export async function listActiveWorkspaceCustomers(
  client: PoolClient,
  workspaceId: string,
): Promise<CustomerRecord[]> {
  const res = await client.query<{
    id: string;
    name: string;
    name_key: string;
    locality: string;
    default_address: string | null;
    discount_bps: number;
    active: boolean;
  }>(
    `SELECT id, name, name_key, locality, default_address, discount_bps, active
     FROM orderflow.customers
     WHERE workspace_id = $1 AND active = true
     ORDER BY name ASC, locality ASC`,
    [workspaceId],
  );

  return res.rows.map((r) => ({
    id: r.id,
    name: r.name,
    nameKey: r.name_key,
    locality: r.locality,
    defaultAddress: r.default_address,
    discountBps: r.discount_bps,
    active: r.active,
  }));
}

export async function listActiveWorkspaceProducts(
  client: PoolClient,
  workspaceId: string,
): Promise<ProductRecord[]> {
  const res = await client.query<{
    id: string;
    sku: string;
    name: string;
    name_key: string;
    variant_label: string;
    sell_unit: string;
    unit_price_paise: string;
    active: boolean;
    on_hand: number | null;
    aliases: string[] | null;
  }>(
    `SELECT p.id, p.sku, p.name, p.name_key, p.variant_label, p.sell_unit,
            p.unit_price_paise::text, p.active, s.on_hand,
            COALESCE(array_agg(pa.alias_key) FILTER (WHERE pa.alias_key IS NOT NULL), '{}') AS aliases
     FROM orderflow.products p
     LEFT JOIN orderflow.stock s
       ON s.workspace_id = p.workspace_id AND s.product_id = p.id
     LEFT JOIN orderflow.product_aliases pa
       ON pa.workspace_id = p.workspace_id AND pa.product_id = p.id
     WHERE p.workspace_id = $1 AND p.active = true
     GROUP BY p.id, p.sku, p.name, p.name_key, p.variant_label, p.sell_unit,
              p.unit_price_paise, p.active, s.on_hand
     ORDER BY p.sku ASC`,
    [workspaceId],
  );

  return res.rows.map((r) => ({
    id: r.id,
    sku: r.sku,
    name: r.name,
    nameKey: r.name_key,
    variantLabel: r.variant_label,
    sellUnit: r.sell_unit,
    unitPricePaise: r.unit_price_paise,
    active: r.active,
    onHand: r.on_hand,
    aliases: r.aliases ?? [],
  }));
}

const DEFAULT_CATALOG_TTL_MS = 5_000;

interface WorkspaceCatalogEntry {
  workspaceId: string;
  expiresAt: number;
  customers: CustomerRecord[];
  products: ProductRecord[];
}

const workspaceCatalogCache = new Map<string, WorkspaceCatalogEntry>();

/**
 * Returns active customers & products scoped strictly to (actorUserId, workspaceId),
 * cached briefly in-memory to accelerate repeated local extraction runs.
 */
export async function getCachedWorkspaceCatalog(
  client: PoolClient,
  workspaceId: string,
  actorUserId: string,
  ttlMs: number = DEFAULT_CATALOG_TTL_MS,
): Promise<{
  customers: CustomerRecord[];
  products: ProductRecord[];
  cacheHit: boolean;
}> {
  const key = `${actorUserId}:${workspaceId}`;
  const now = Date.now();
  const cached = workspaceCatalogCache.get(key);
  if (cached && cached.expiresAt > now) {
    return {
      customers: cached.customers,
      products: cached.products,
      cacheHit: true,
    };
  }

  const [customers, products] = await Promise.all([
    listActiveWorkspaceCustomers(client, workspaceId),
    listActiveWorkspaceProducts(client, workspaceId),
  ]);

  if (ttlMs > 0) {
    workspaceCatalogCache.set(key, {
      workspaceId,
      expiresAt: now + ttlMs,
      customers,
      products,
    });
  }

  return { customers, products, cacheHit: false };
}

export function invalidateWorkspaceCatalogCache(workspaceId?: string): void {
  if (!workspaceId) {
    workspaceCatalogCache.clear();
    return;
  }
  for (const [key, entry] of workspaceCatalogCache.entries()) {
    if (entry.workspaceId === workspaceId) {
      workspaceCatalogCache.delete(key);
    }
  }
}

export interface OrderSummaryRow {
  id: string;
  createdAt: string;
  customerName: string;
  customerLocality: string;
  totalPaise: string;
  lineCount: number;
  deliveryDate: string | null;
}

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
}

export function encodeCursor(parts: string[]): string {
  return Buffer.from(JSON.stringify(parts), 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string | null, expectedLen: number): string[] | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === expectedLen &&
      parsed.every((v) => typeof v === 'string')
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function listWorkspaceOrders(
  client: PoolClient,
  workspaceId: string,
  cursor: string | null,
  limit = 25,
): Promise<PaginatedResult<OrderSummaryRow>> {
  const safeLimit = Math.min(Math.max(1, limit), 25);
  const decoded = decodeCursor(cursor, 2);

  const params: unknown[] = [workspaceId, safeLimit + 1];
  let cursorClause = '';
  if (decoded) {
    params.push(decoded[0], decoded[1]);
    cursorClause = `AND (o.created_at, o.id) < ($3::timestamptz, $4::uuid)`;
  }

  const res = await client.query<{
    id: string;
    created_at: Date;
    customer_name: string;
    customer_locality: string;
    total_paise: string;
    delivery_date: string | null;
    line_count: string;
  }>(
    `SELECT o.id, o.created_at, o.customer_name, o.customer_locality,
            o.total_paise::text, o.delivery_date::text,
            COUNT(ol.id)::text AS line_count
     FROM orderflow.orders o
     LEFT JOIN orderflow.order_lines ol
       ON ol.workspace_id = o.workspace_id AND ol.order_id = o.id
     WHERE o.workspace_id = $1 ${cursorClause}
     GROUP BY o.id, o.created_at, o.customer_name, o.customer_locality, o.total_paise, o.delivery_date
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT $2`,
    params,
  );

  const hasMore = res.rows.length > safeLimit;
  const slice = res.rows.slice(0, safeLimit);
  const items: OrderSummaryRow[] = slice.map((r) => ({
    id: r.id,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    customerName: r.customer_name,
    customerLocality: r.customer_locality,
    totalPaise: r.total_paise,
    lineCount: Number(r.line_count),
    deliveryDate: r.delivery_date ? String(r.delivery_date).slice(0, 10) : null,
  }));

  const last = slice[slice.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor([
          last.created_at instanceof Date ? last.created_at.toISOString() : String(last.created_at),
          last.id,
        ])
      : null;

  return { items, nextCursor };
}

export async function getTodayOrderCount(
  client: PoolClient,
  workspaceId: string,
  now: Date = new Date(),
): Promise<number> {
  const kolkataDate = getKolkataDateString(now);
  const dayStart = `${kolkataDate}T00:00:00+05:30`;
  const res = await client.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt
     FROM orderflow.orders
     WHERE workspace_id = $1
       AND created_at >= $2::timestamptz
       AND created_at < ($2::timestamptz + interval '1 day')`,
    [workspaceId, dayStart],
  );
  return Number(res.rows[0]?.cnt ?? '0');
}

export async function searchWorkspaceProducts(
  client: PoolClient,
  workspaceId: string,
  query: string,
  cursor: string | null,
  limit = 25,
): Promise<PaginatedResult<ProductRecord>> {
  const safeLimit = Math.min(Math.max(1, limit), 25);
  const norm = normalizeLookupKey(query);
  const decoded = decodeCursor(cursor, 2);

  const params: unknown[] = [workspaceId, safeLimit + 1];
  let searchClause = '';
  if (norm) {
    params.push(`%${norm}%`, norm);
    const patternIdx = params.length - 1;
    const normIdx = params.length;
    searchClause = `AND (
      p.name_key LIKE $${patternIdx}
      OR lower(p.sku) LIKE $${patternIdx}
      OR p.variant_label ILIKE $${patternIdx}
      OR similarity(p.name_key, $${normIdx}) >= 0.25
      OR EXISTS (
        SELECT 1 FROM orderflow.product_aliases pa2
        WHERE pa2.workspace_id = p.workspace_id
          AND pa2.product_id = p.id
          AND pa2.alias_key LIKE $${patternIdx}
      )
    )`;
  }

  let cursorClause = '';
  if (decoded) {
    params.push(decoded[0], decoded[1]);
    const skuIdx = params.length - 1;
    const idIdx = params.length;
    cursorClause = `AND (p.sku, p.id) > ($${skuIdx}::text, $${idIdx}::uuid)`;
  }

  const res = await client.query<{
    id: string;
    sku: string;
    name: string;
    name_key: string;
    variant_label: string;
    sell_unit: string;
    unit_price_paise: string;
    active: boolean;
    on_hand: number | null;
    aliases: string[] | null;
  }>(
    `SELECT p.id, p.sku, p.name, p.name_key, p.variant_label, p.sell_unit,
            p.unit_price_paise::text, p.active, s.on_hand,
            COALESCE(array_agg(pa.alias_key) FILTER (WHERE pa.alias_key IS NOT NULL), '{}') AS aliases
     FROM orderflow.products p
     LEFT JOIN orderflow.stock s
       ON s.workspace_id = p.workspace_id AND s.product_id = p.id
     LEFT JOIN orderflow.product_aliases pa
       ON pa.workspace_id = p.workspace_id AND pa.product_id = p.id
     WHERE p.workspace_id = $1 AND p.active = true ${searchClause} ${cursorClause}
     GROUP BY p.id, p.sku, p.name, p.name_key, p.variant_label, p.sell_unit,
              p.unit_price_paise, p.active, s.on_hand
     ORDER BY p.sku ASC, p.id ASC
     LIMIT $2`,
    params,
  );

  const hasMore = res.rows.length > safeLimit;
  const slice = res.rows.slice(0, safeLimit);
  const items: ProductRecord[] = slice.map((r) => ({
    id: r.id,
    sku: r.sku,
    name: r.name,
    nameKey: r.name_key,
    variantLabel: r.variant_label,
    sellUnit: r.sell_unit,
    unitPricePaise: r.unit_price_paise,
    active: r.active,
    onHand: r.on_hand,
    aliases: r.aliases ?? [],
  }));

  const last = slice[slice.length - 1];
  const nextCursor = hasMore && last ? encodeCursor([last.sku, last.id]) : null;

  return { items, nextCursor };
}

export async function searchWorkspaceCustomers(
  client: PoolClient,
  workspaceId: string,
  query: string,
  cursor: string | null,
  limit = 25,
): Promise<PaginatedResult<CustomerRecord>> {
  const safeLimit = Math.min(Math.max(1, limit), 25);
  const norm = normalizeLookupKey(query);
  const decoded = decodeCursor(cursor, 3);

  const params: unknown[] = [workspaceId, safeLimit + 1];
  let searchClause = '';
  if (norm) {
    params.push(`%${norm}%`);
    const patternIdx = params.length;
    searchClause = `AND (
      c.name_key LIKE $${patternIdx}
      OR lower(c.locality) LIKE $${patternIdx}
    )`;
  }

  let cursorClause = '';
  if (decoded) {
    params.push(decoded[0], decoded[1], decoded[2]);
    const nIdx = params.length - 2;
    const lIdx = params.length - 1;
    const idIdx = params.length;
    cursorClause = `AND (c.name, c.locality, c.id) > ($${nIdx}::text, $${lIdx}::text, $${idIdx}::uuid)`;
  }

  const res = await client.query<{
    id: string;
    name: string;
    name_key: string;
    locality: string;
    default_address: string | null;
    discount_bps: number;
    active: boolean;
  }>(
    `SELECT c.id, c.name, c.name_key, c.locality, c.default_address, c.discount_bps, c.active
     FROM orderflow.customers c
     WHERE c.workspace_id = $1 AND c.active = true ${searchClause} ${cursorClause}
     ORDER BY c.name ASC, c.locality ASC, c.id ASC
     LIMIT $2`,
    params,
  );

  const hasMore = res.rows.length > safeLimit;
  const slice = res.rows.slice(0, safeLimit);
  const items: CustomerRecord[] = slice.map((r) => ({
    id: r.id,
    name: r.name,
    nameKey: r.name_key,
    locality: r.locality,
    defaultAddress: r.default_address,
    discountBps: r.discount_bps,
    active: r.active,
  }));

  const last = slice[slice.length - 1];
  const nextCursor =
    hasMore && last ? encodeCursor([last.name, last.locality, last.id]) : null;

  return { items, nextCursor };
}

export interface CustomerDuplicateCheckResult {
  exactDuplicate: CustomerRecord | null;
  potentialDuplicates: CustomerRecord[];
}

export interface CreateCustomerInput {
  name: string;
  locality: string;
  defaultAddress?: string | null;
  discountBps?: number;
  confirmDuplicate?: boolean;
}

export type CreateCustomerOutcome =
  | { status: 'created'; customer: CustomerRecord }
  | { status: 'exact_duplicate'; existingCustomer: CustomerRecord }
  | { status: 'potential_duplicate'; potentialDuplicates: CustomerRecord[] };

export async function checkWorkspaceCustomerDuplicates(
  client: PoolClient,
  workspaceId: string,
  name: string,
  locality: string,
): Promise<CustomerDuplicateCheckResult> {
  const nameKey = normalizeLookupKey(name);
  const localityKey = normalizeLookupKey(locality);
  const activeCustomers = await listActiveWorkspaceCustomers(client, workspaceId);

  if (!nameKey) {
    return { exactDuplicate: null, potentialDuplicates: [] };
  }

  const exactDuplicate =
    localityKey !== ''
      ? activeCustomers.find(
          (c) =>
            c.nameKey === nameKey &&
            normalizeLookupKey(c.locality) === localityKey,
        ) ?? null
      : null;

  const fullQuery = locality ? `${name} ${locality}` : name;
  const scoredPotentials = activeCustomers
    .filter((c) => c.id !== exactDuplicate?.id)
    .map((c) => {
      const dealerScore = scoreDealerCandidates(name, [c], fullQuery).score;
      const trigram = trigramSimilarity(nameKey, c.nameKey);
      const sameName = c.nameKey === nameKey;
      const isPotential = sameName || dealerScore >= 70 || trigram >= 0.45;
      return {
        customer: c,
        rank: (sameName ? 200 : 0) + Math.max(dealerScore, Math.round(trigram * 100)),
        isPotential,
      };
    })
    .filter((entry) => entry.isPotential)
    .sort((a, b) => b.rank - a.rank || a.customer.name.localeCompare(b.customer.name))
    .slice(0, 5)
    .map((entry) => entry.customer);

  return {
    exactDuplicate,
    potentialDuplicates: scoredPotentials,
  };
}

export async function createWorkspaceCustomer(
  client: PoolClient,
  workspaceId: string,
  input: CreateCustomerInput,
): Promise<CreateCustomerOutcome> {
  const cleanName = input.name.normalize('NFKC').trim().replace(/\s+/g, ' ');
  const cleanLocality = input.locality.normalize('NFKC').trim().replace(/\s+/g, ' ');
  const nameKey = normalizeLookupKey(cleanName);
  const cleanAddress = input.defaultAddress?.normalize('NFKC').trim() || null;
  const discountBps = Math.min(10_000, Math.max(0, Math.trunc(input.discountBps ?? 0)));

  const dupCheck = await checkWorkspaceCustomerDuplicates(
    client,
    workspaceId,
    cleanName,
    cleanLocality,
  );
  if (dupCheck.exactDuplicate) {
    return {
      status: 'exact_duplicate',
      existingCustomer: dupCheck.exactDuplicate,
    };
  }
  if (!input.confirmDuplicate && dupCheck.potentialDuplicates.length > 0) {
    return {
      status: 'potential_duplicate',
      potentialDuplicates: dupCheck.potentialDuplicates,
    };
  }

  try {
    const res = await client.query<{
      id: string;
      name: string;
      name_key: string;
      locality: string;
      default_address: string | null;
      discount_bps: number;
      active: boolean;
    }>(
      `INSERT INTO orderflow.customers (
         workspace_id, name, name_key, locality, default_address, discount_bps, active
       )
       VALUES ($1, $2, $3, $4, $5, $6, true)
       RETURNING id, name, name_key, locality, default_address, discount_bps, active`,
      [workspaceId, cleanName, nameKey, cleanLocality, cleanAddress, discountBps],
    );

    const row = res.rows[0]!;
    return {
      status: 'created',
      customer: {
        id: row.id,
        name: row.name,
        nameKey: row.name_key,
        locality: row.locality,
        defaultAddress: row.default_address,
        discountBps: row.discount_bps,
        active: row.active,
      },
    };
  } catch (err) {
    const pgCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : null;
    if (pgCode === '23505') {
      const retryCheck = await checkWorkspaceCustomerDuplicates(
        client,
        workspaceId,
        cleanName,
        cleanLocality,
      );
      if (retryCheck.exactDuplicate) {
        return {
          status: 'exact_duplicate',
          existingCustomer: retryCheck.exactDuplicate,
        };
      }
    }
    throw err;
  }
}

export async function getWorkspaceOrderById(
  client: PoolClient,
  workspaceId: string,
  orderId: string,
): Promise<SavedOrderSnapshot | null> {
  return loadSavedOrderById(client, workspaceId, orderId);
}
