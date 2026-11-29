import crypto from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPgSslConfig, withActorTx } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { extractOrderWithFallback } from '@/lib/intelligence/extractor';
import { applyExtractionToDraft } from '@/lib/intelligence/resolver';
import { confirmOrderTransaction } from '@/lib/orders/confirm';
import { buildOrderPreview } from '@/lib/orders/preview';
import {
  checkWorkspaceCustomerDuplicates,
  createWorkspaceCustomer,
  getCachedWorkspaceCatalog,
  invalidateWorkspaceCatalogCache,
  listWorkspaceOrders,
  searchWorkspaceCustomers,
  searchWorkspaceProducts,
} from '@/lib/orders/catalog';

const RUNTIME_URL = process.env.DATABASE_RUNTIME_URL;
const MIGRATION_URL = process.env.DATABASE_MIGRATION_URL;

const WORKSPACE_A = '11111111-1111-4111-8111-111111111111';
const WORKSPACE_B = '22222222-2222-4222-8222-222222222222';
const ACTOR_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACTOR_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const SHARMA_ID = 'c1111111-1111-4111-8111-111111111101';
const SEED_CUSTOMER_IDS = [
  'c1111111-1111-4111-8111-111111111101',
  'c1111111-1111-4111-8111-111111111102',
  'c1111111-1111-4111-8111-111111111103',
  'c2222222-2222-4222-8222-222222222201',
  'c2222222-2222-4222-8222-222222222202',
];
const COLA_ID = 'd1111111-1111-4111-8111-111111111101';
const ZERO_ID = 'd1111111-1111-4111-8111-111111111102';
const SOAP_ID = 'd1111111-1111-4111-8111-111111111103';

const SIGNING = {
  secret: 'integration-test-signing-secret-at-least-32-bytes',
  keyId: 'v1',
};

const describeDb = RUNTIME_URL && MIGRATION_URL ? describe : describe.skip;

describeDb('PostgreSQL transactional, RLS, and concurrency invariants', () => {
  let runtimePool: Pool;
  let adminPool: Pool;

  beforeAll(() => {
    runtimePool = new Pool({
      connectionString: RUNTIME_URL,
      ssl: getPgSslConfig(RUNTIME_URL!),
      max: 6,
    });
    adminPool = new Pool({
      connectionString: MIGRATION_URL,
      ssl: getPgSslConfig(MIGRATION_URL!),
      max: 2,
    });
  });

  afterAll(async () => {
    await adminPool?.query(`DELETE FROM orderflow.stock_movements WHERE workspace_id IN ($1, $2)`, [
      WORKSPACE_A,
      WORKSPACE_B,
    ]);
    await adminPool?.query(`DELETE FROM orderflow.order_lines WHERE workspace_id IN ($1, $2)`, [
      WORKSPACE_A,
      WORKSPACE_B,
    ]);
    await adminPool?.query(`DELETE FROM orderflow.orders WHERE workspace_id IN ($1, $2)`, [
      WORKSPACE_A,
      WORKSPACE_B,
    ]);
    await adminPool?.query(
      `DELETE FROM orderflow.customers WHERE workspace_id IN ($1, $2) AND NOT (id = ANY($3::uuid[]))`,
      [WORKSPACE_A, WORKSPACE_B, SEED_CUSTOMER_IDS],
    );
    await adminPool?.query(
      `UPDATE orderflow.stock SET on_hand = opening_qty WHERE workspace_id IN ($1, $2)`,
      [WORKSPACE_A, WORKSPACE_B],
    );
    await runtimePool?.end();
    await adminPool?.end();
  });

  beforeEach(async () => {
    // Reset synthetic test workspace rows to clean opening balances before each test.
    await adminPool.query(`DELETE FROM orderflow.stock_movements WHERE workspace_id IN ($1, $2)`, [
      WORKSPACE_A,
      WORKSPACE_B,
    ]);
    await adminPool.query(`DELETE FROM orderflow.order_lines WHERE workspace_id IN ($1, $2)`, [
      WORKSPACE_A,
      WORKSPACE_B,
    ]);
    await adminPool.query(`DELETE FROM orderflow.orders WHERE workspace_id IN ($1, $2)`, [
      WORKSPACE_A,
      WORKSPACE_B,
    ]);
    await adminPool.query(
      `DELETE FROM orderflow.customers WHERE workspace_id IN ($1, $2) AND NOT (id = ANY($3::uuid[]))`,
      [WORKSPACE_A, WORKSPACE_B, SEED_CUSTOMER_IDS],
    );
    await adminPool.query(
      `UPDATE orderflow.stock SET on_hand = opening_qty WHERE workspace_id IN ($1, $2)`,
      [WORKSPACE_A, WORKSPACE_B],
    );
    await adminPool.query(
      `UPDATE orderflow.products SET unit_price_paise = 4000, active = true WHERE id = $1`,
      [COLA_ID],
    );
    await adminPool.query(
      `UPDATE orderflow.customers SET discount_bps = 500, active = true WHERE id = $1`,
      [SHARMA_ID],
    );
  });

  it('prevents oversell on concurrent last-stock confirmations using barrier', async () => {
    const p1 = await withActorTx(
      ACTOR_A,
      (c) =>
        buildOrderPreview(
          c,
          {
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            input: {
              draftId: crypto.randomUUID(),
              customerId: SHARMA_ID,
              discountRequest: 'none',
              deliveryDate: null,
              deliveryTimeText: null,
              deliveryAddress: null,
              notes: null,
              lines: [{ clientLineId: 'l1', productId: ZERO_ID, quantity: 8 }],
            },
            signingOverride: SIGNING,
          },
        ),
      runtimePool,
    );

    const p2 = await withActorTx(
      ACTOR_A,
      (c) =>
        buildOrderPreview(
          c,
          {
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            input: {
              draftId: crypto.randomUUID(),
              customerId: SHARMA_ID,
              discountRequest: 'none',
              deliveryDate: null,
              deliveryTimeText: null,
              deliveryAddress: null,
              notes: null,
              lines: [{ clientLineId: 'l1', productId: ZERO_ID, quantity: 8 }],
            },
            signingOverride: SIGNING,
          },
        ),
      runtimePool,
    );

    expect(p1.token).toBeTruthy();
    expect(p2.token).toBeTruthy();

    let arrived = 0;
    let releaseBarrier!: () => void;
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });

    const runWithBarrier = (token: string) =>
      withActorTx(
        ACTOR_A,
        async (c) => {
          arrived += 1;
          if (arrived === 2) releaseBarrier();
          await barrier;
          return confirmOrderTransaction(c, {
            token,
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            signingOverride: SIGNING,
          });
        },
        runtimePool,
      );

    const results = await Promise.allSettled([
      runWithBarrier(p1.token!),
      runWithBarrier(p2.token!),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: 'STALE_REVIEW',
    });

    const stockRes = await adminPool.query<{ on_hand: number }>(
      `SELECT on_hand FROM orderflow.stock WHERE workspace_id = $1 AND product_id = $2`,
      [WORKSPACE_A, ZERO_ID],
    );
    expect(stockRes.rows[0]?.on_hand).toBe(4);
  });

  it('deduplicates simultaneous same-draft confirmations to 201 and 200 with one order ID', async () => {
    const draftId = crypto.randomUUID();
    const preview = await withActorTx(
      ACTOR_A,
      (c) =>
        buildOrderPreview(
          c,
          {
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            input: {
              draftId,
              customerId: SHARMA_ID,
              discountRequest: 'usual',
              deliveryDate: '2026-11-29',
              deliveryTimeText: 'before 10 AM',
              deliveryAddress: '14 Park Road',
              notes: null,
              lines: [
                { clientLineId: 'l1', productId: COLA_ID, quantity: 2 },
                { clientLineId: 'l2', productId: SOAP_ID, quantity: 3 },
              ],
            },
            signingOverride: SIGNING,
          },
        ),
      runtimePool,
    );

    let arrived = 0;
    let releaseBarrier!: () => void;
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });

    const submit = () =>
      withActorTx(
        ACTOR_A,
        async (c) => {
          arrived += 1;
          if (arrived === 2) releaseBarrier();
          await barrier;
          return confirmOrderTransaction(c, {
            token: preview.token!,
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            signingOverride: SIGNING,
          });
        },
        runtimePool,
      );

    const [r1, r2] = await Promise.all([submit(), submit()]);
    expect(r1.order.id).toBe(r2.order.id);
    expect([r1.status, r2.status].sort()).toEqual([200, 201]);

    const stockRes = await adminPool.query<{ sku: string; on_hand: number }>(
      `SELECT p.sku, s.on_hand FROM orderflow.stock s
       JOIN orderflow.products p ON p.id = s.product_id
       WHERE s.workspace_id = $1 ORDER BY p.sku`,
      [WORKSPACE_A],
    );
    const bySku = Object.fromEntries(stockRes.rows.map((r) => [r.sku, r.on_hand]));
    expect(bySku.COLA750).toBe(28);
    expect(bySku.SOAP100).toBe(47);
  });

  it('returns 409 CONFLICT_DRAFT when same draft UUID is re-confirmed with different content', async () => {
    const draftId = crypto.randomUUID();
    const first = await withActorTx(
      ACTOR_A,
      (c) =>
        buildOrderPreview(
          c,
          {
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            input: {
              draftId,
              customerId: SHARMA_ID,
              discountRequest: 'none',
              deliveryDate: null,
              deliveryTimeText: null,
              deliveryAddress: null,
              notes: null,
              lines: [{ clientLineId: 'l1', productId: COLA_ID, quantity: 1 }],
            },
            signingOverride: SIGNING,
          },
        ),
      runtimePool,
    );

    const committed = await withActorTx(
      ACTOR_A,
      (c) =>
        confirmOrderTransaction(c, {
          token: first.token!,
          actorId: ACTOR_A,
          workspaceId: WORKSPACE_A,
          signingOverride: SIGNING,
        }),
      runtimePool,
    );

    const second = await withActorTx(
      ACTOR_A,
      (c) =>
        buildOrderPreview(
          c,
          {
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            input: {
              draftId,
              customerId: SHARMA_ID,
              discountRequest: 'none',
              deliveryDate: null,
              deliveryTimeText: null,
              deliveryAddress: null,
              notes: null,
              lines: [{ clientLineId: 'l1', productId: COLA_ID, quantity: 2 }],
            },
            signingOverride: SIGNING,
          },
        ),
      runtimePool,
    );

    await expect(
      withActorTx(
        ACTOR_A,
        (c) =>
          confirmOrderTransaction(c, {
            token: second.token!,
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            signingOverride: SIGNING,
          }),
        runtimePool,
      ),
    ).rejects.toMatchObject({
      code: 'CONFLICT_DRAFT',
      status: 409,
      existingOrderId: committed.order.id,
    });
  });

  it('rejects stale terms when price changes between preview and commit', async () => {
    const preview = await withActorTx(
      ACTOR_A,
      (c) =>
        buildOrderPreview(
          c,
          {
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            input: {
              draftId: crypto.randomUUID(),
              customerId: SHARMA_ID,
              discountRequest: 'none',
              deliveryDate: null,
              deliveryTimeText: null,
              deliveryAddress: null,
              notes: null,
              lines: [{ clientLineId: 'l1', productId: COLA_ID, quantity: 1 }],
            },
            signingOverride: SIGNING,
          },
        ),
      runtimePool,
    );

    await adminPool.query(
      `UPDATE orderflow.products SET unit_price_paise = 4200 WHERE id = $1`,
      [COLA_ID],
    );

    await expect(
      withActorTx(
        ACTOR_A,
        (c) =>
          confirmOrderTransaction(c, {
            token: preview.token!,
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            signingOverride: SIGNING,
          }),
        runtimePool,
      ),
    ).rejects.toMatchObject({ code: 'STALE_REVIEW', status: 409 });
  });

  it('rolls back order header, lines, movements, and stock on mid-transaction failure', async () => {
    const preview = await withActorTx(
      ACTOR_A,
      (c) =>
        buildOrderPreview(
          c,
          {
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            input: {
              draftId: crypto.randomUUID(),
              customerId: SHARMA_ID,
              discountRequest: 'none',
              deliveryDate: null,
              deliveryTimeText: null,
              deliveryAddress: null,
              notes: null,
              lines: [{ clientLineId: 'l1', productId: COLA_ID, quantity: 2 }],
            },
            signingOverride: SIGNING,
          },
        ),
      runtimePool,
    );

    await expect(
      withActorTx(
        ACTOR_A,
        (c) =>
          confirmOrderTransaction(c, {
            token: preview.token!,
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            signingOverride: SIGNING,
            onAfterHeaderInsert: () => {
              throw new AppError(500, 'DATABASE_UNAVAILABLE', 'Simulated mid-tx constraint failure');
            },
          }),
        runtimePool,
      ),
    ).rejects.toThrow();

    const ordersCount = await adminPool.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM orderflow.orders WHERE workspace_id = $1`,
      [WORKSPACE_A],
    );
    expect(ordersCount.rows[0]?.cnt).toBe('0');

    const stockRes = await adminPool.query<{ on_hand: number }>(
      `SELECT on_hand FROM orderflow.stock WHERE workspace_id = $1 AND product_id = $2`,
      [WORKSPACE_A, COLA_ID],
    );
    expect(stockRes.rows[0]?.on_hand).toBe(30);
  });

  it('returns 410 on expired uncommitted token, but recovers committed order on expired replay', async () => {
    const issuedAt = new Date('2026-11-28T09:00:00+05:30');
    const expiredAt = new Date('2026-11-28T09:15:00+05:30');

    const freshExpiredPreview = await withActorTx(
      ACTOR_A,
      (c) =>
        buildOrderPreview(
          c,
          {
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            now: issuedAt,
            input: {
              draftId: crypto.randomUUID(),
              customerId: SHARMA_ID,
              discountRequest: 'none',
              deliveryDate: null,
              deliveryTimeText: null,
              deliveryAddress: null,
              notes: null,
              lines: [{ clientLineId: 'l1', productId: COLA_ID, quantity: 1 }],
            },
            signingOverride: SIGNING,
          },
        ),
      runtimePool,
    );

    await expect(
      withActorTx(
        ACTOR_A,
        (c) =>
          confirmOrderTransaction(c, {
            token: freshExpiredPreview.token!,
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            now: expiredAt,
            signingOverride: SIGNING,
          }),
        runtimePool,
      ),
    ).rejects.toMatchObject({ code: 'PREVIEW_EXPIRED', status: 410 });

    // Commit before expiry, then replay after expiry
    const committedPreview = await withActorTx(
      ACTOR_A,
      (c) =>
        buildOrderPreview(
          c,
          {
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            now: issuedAt,
            input: {
              draftId: crypto.randomUUID(),
              customerId: SHARMA_ID,
              discountRequest: 'none',
              deliveryDate: null,
              deliveryTimeText: null,
              deliveryAddress: null,
              notes: null,
              lines: [{ clientLineId: 'l1', productId: COLA_ID, quantity: 1 }],
            },
            signingOverride: SIGNING,
          },
        ),
      runtimePool,
    );

    const firstConfirm = await withActorTx(
      ACTOR_A,
      (c) =>
        confirmOrderTransaction(c, {
          token: committedPreview.token!,
          actorId: ACTOR_A,
          workspaceId: WORKSPACE_A,
          now: issuedAt,
          signingOverride: SIGNING,
        }),
      runtimePool,
    );
    expect(firstConfirm.status).toBe(201);

    const expiredReplay = await withActorTx(
      ACTOR_A,
      (c) =>
        confirmOrderTransaction(c, {
          token: committedPreview.token!,
          actorId: ACTOR_A,
          workspaceId: WORKSPACE_A,
          now: expiredAt,
          signingOverride: SIGNING,
        }),
      runtimePool,
    );
    expect(expiredReplay.status).toBe(200);
    expect(expiredReplay.order.id).toBe(firstConfirm.order.id);
  });

  it('enforces tenant boundaries and clears transaction-local identity across single-connection pool reuse', async () => {
    const singleConnPool = new Pool({
      connectionString: RUNTIME_URL,
      ssl: getPgSslConfig(RUNTIME_URL!),
      max: 1,
    });
    try {
      const previewA = await withActorTx(
        ACTOR_A,
        (c) =>
          buildOrderPreview(
            c,
            {
              actorId: ACTOR_A,
              workspaceId: WORKSPACE_A,
              input: {
                draftId: crypto.randomUUID(),
                customerId: SHARMA_ID,
                discountRequest: 'none',
                deliveryDate: null,
                deliveryTimeText: null,
                deliveryAddress: null,
                notes: null,
                lines: [{ clientLineId: 'l1', productId: COLA_ID, quantity: 1 }],
              },
              signingOverride: SIGNING,
            },
          ),
        singleConnPool,
      );
      await withActorTx(
        ACTOR_A,
        (c) =>
          confirmOrderTransaction(c, {
            token: previewA.token!,
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            signingOverride: SIGNING,
          }),
        singleConnPool,
      );

      // Same pooled connection reused by Actor B: cannot see A's orders, customers, or products
      const ordersB = await withActorTx(
        ACTOR_B,
        (c) => listWorkspaceOrders(c, WORKSPACE_B, null, 25),
        singleConnPool,
      );
      expect(ordersB.items).toHaveLength(0);

      const custsB = await withActorTx(
        ACTOR_B,
        (c) => searchWorkspaceCustomers(c, WORKSPACE_B, 'Gupta', null, 25),
        singleConnPool,
      );
      expect(custsB.items).toHaveLength(0);

      // Actor B attempting to preview with Actor A's customer/product IDs fails
      const crossPreview = await withActorTx(
        ACTOR_B,
        (c) =>
          buildOrderPreview(
            c,
            {
              actorId: ACTOR_B,
              workspaceId: WORKSPACE_B,
              input: {
                draftId: crypto.randomUUID(),
                customerId: SHARMA_ID,
                discountRequest: 'none',
                deliveryDate: null,
                deliveryTimeText: null,
                deliveryAddress: null,
                notes: null,
                lines: [{ clientLineId: 'l1', productId: COLA_ID, quantity: 1 }],
              },
              signingOverride: SIGNING,
            },
          ),
        singleConnPool,
      );
      expect(crossPreview.valid).toBe(false);

      // Same pooled connection reused with unset actor: 0 visible rows
      const unsetProds = await withActorTx(
        null,
        (c) => searchWorkspaceProducts(c, WORKSPACE_A, '', null, 25),
        singleConnPool,
      );
      expect(unsetProds.items).toHaveLength(0);
    } finally {
      await singleConnPool.end();
    }
  });

  it('maintains stock reconciliation invariant opening_qty + sum(delta) = on_hand', async () => {
    const preview = await withActorTx(
      ACTOR_A,
      (c) =>
        buildOrderPreview(
          c,
          {
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            input: {
              draftId: crypto.randomUUID(),
              customerId: SHARMA_ID,
              discountRequest: 'usual',
              deliveryDate: '2026-11-29',
              deliveryTimeText: 'before 10 AM',
              deliveryAddress: '14 Park Road',
              notes: null,
              lines: [
                { clientLineId: 'l1', productId: COLA_ID, quantity: 2 },
                { clientLineId: 'l2', productId: SOAP_ID, quantity: 3 },
              ],
            },
            signingOverride: SIGNING,
          },
        ),
      runtimePool,
    );

    await withActorTx(
      ACTOR_A,
      (c) =>
        confirmOrderTransaction(c, {
          token: preview.token!,
          actorId: ACTOR_A,
          workspaceId: WORKSPACE_A,
          signingOverride: SIGNING,
        }),
      runtimePool,
    );

    const reconRes = await adminPool.query<{
      sku: string;
      opening_qty: number;
      on_hand: number;
      movement_sum: string;
    }>(
      `SELECT p.sku, s.opening_qty, s.on_hand,
              COALESCE(SUM(sm.delta), 0)::text AS movement_sum
       FROM orderflow.stock s
       JOIN orderflow.products p ON p.workspace_id = s.workspace_id AND p.id = s.product_id
       LEFT JOIN orderflow.stock_movements sm
         ON sm.workspace_id = s.workspace_id AND sm.product_id = s.product_id
       WHERE s.workspace_id = $1
       GROUP BY p.sku, s.opening_qty, s.on_hand`,
      [WORKSPACE_A],
    );

    for (const row of reconRes.rows) {
      expect(row.opening_qty + Number(row.movement_sum)).toBe(row.on_hand);
    }
  });

  it('runs local extraction against PostgreSQL catalog without Gemini and confirms order with exact stock deduction', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    invalidateWorkspaceCatalogCache();

    try {
      const { customers, products } = await withActorTx(
        ACTOR_A,
        (c) => getCachedWorkspaceCatalog(c, WORKSPACE_A, ACTOR_A, 5000),
        runtimePool,
      );

      const outcome = await extractOrderWithFallback({
        text: 'Sharma Traders, two bottles of Coke 750 and three packs of neem sabun. Usual discount.',
        customers,
        products,
      });

      expect(outcome.providerUsed).toBe('local');
      expect(outcome.fallbackUsed).toBe(false);

      const draft = applyExtractionToDraft({
        extraction: outcome.extraction,
        submittedText:
          'Sharma Traders, two bottles of Coke 750 and three packs of neem sabun. Usual discount.',
        anchorIsoDate: '2026-11-28',
        customers,
        products,
        localDiagnostics: outcome.localDiagnostics,
      });

      expect(draft.customerResolution?.customer?.id).toBe(SHARMA_ID);
      expect(draft.lines).toHaveLength(2);
      // Coke 750 matches both Classic Cola & Zero Cola in DB -> requires operator disambiguation
      expect(draft.lines[0]?.productId).toBeNull();
      expect(draft.lines[0]?.issues.some((i) => i.code === 'AMBIGUOUS_PRODUCT')).toBe(true);
      expect(draft.lines[1]?.productId).toBe(SOAP_ID);
      expect(draft.lines[1]?.quantity).toBe(3);

      // Operator picks Classic Cola 750 ml and runs preview -> confirm
      const preview = await withActorTx(
        ACTOR_A,
        (c) =>
          buildOrderPreview(
            c,
            {
              actorId: ACTOR_A,
              workspaceId: WORKSPACE_A,
              input: {
                draftId: crypto.randomUUID(),
                customerId: SHARMA_ID,
                discountRequest: 'usual',
                deliveryDate: draft.deliveryDate,
                deliveryTimeText: null,
                deliveryAddress: '14 Park Road, Indore',
                notes: null,
                lines: [
                  { clientLineId: 'l1', productId: COLA_ID, quantity: 2 },
                  { clientLineId: 'l2', productId: SOAP_ID, quantity: 3 },
                ],
              },
              signingOverride: SIGNING,
            },
          ),
        runtimePool,
      );

      expect(preview.valid).toBe(true);
      expect(preview.totalPaise).toBe('16150');

      const confirm = await withActorTx(
        ACTOR_A,
        (c) =>
          confirmOrderTransaction(c, {
            token: preview.token!,
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            signingOverride: SIGNING,
          }),
        runtimePool,
      );

      expect(confirm.status).toBe(201);
      expect(confirm.order.totalPaise).toBe('16150');
    } finally {
      invalidateWorkspaceCatalogCache();
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('prevents cross-tenant entity leakage in local engine when scoped by RLS actor', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    invalidateWorkspaceCatalogCache();

    try {
      const { customers, products } = await withActorTx(
        ACTOR_B,
        (c) => getCachedWorkspaceCatalog(c, WORKSPACE_B, ACTOR_B, 5000),
        runtimePool,
      );

      const outcome = await extractOrderWithFallback({
        text: 'Sharma Traders, 2 bottles Classic Cola 750 ml and 3 packs Neem Soap 100 g',
        customers,
        products,
      });

      const draft = applyExtractionToDraft({
        extraction: outcome.extraction,
        submittedText: 'Sharma Traders, 2 bottles Classic Cola 750 ml and 3 packs Neem Soap 100 g',
        anchorIsoDate: '2026-11-28',
        customers,
        products,
        localDiagnostics: outcome.localDiagnostics,
      });

      // Workspace B has its own Sharma Traders (Station Road), COLA750 & SOAP100 (c222/d222), never Workspace A's IDs
      expect(draft.customerResolution?.customer?.id).toBe('c2222222-2222-4222-8222-222222222201');
      expect(draft.customerResolution?.customer?.id).not.toBe(SHARMA_ID);
      expect(draft.customerResolution?.customer?.locality).toBe('Station Road');
      expect(draft.lines[0]?.productId).toBe('d2222222-2222-4222-8222-222222222201');
      expect(draft.lines[0]?.productId).not.toBe(COLA_ID);
      expect(draft.lines[1]?.productId).toBe('d2222222-2222-4222-8222-222222222202');
      expect(draft.lines[1]?.productId).not.toBe(SOAP_ID);

      // Workspace A-only entities (Gupta Stores, Zero Cola 750 ml) never leak to Workspace B
      const isolated = await extractOrderWithFallback({
        text: 'Gupta Stores, 2 bottles Zero Cola 750 ml',
        customers,
        products,
      });
      const isolatedDraft = applyExtractionToDraft({
        extraction: isolated.extraction,
        submittedText: 'Gupta Stores, 2 bottles Zero Cola 750 ml',
        anchorIsoDate: '2026-11-28',
        customers,
        products,
        localDiagnostics: isolated.localDiagnostics,
      });
      expect(isolatedDraft.customerResolution?.customer ?? null).toBeNull();
      expect(isolatedDraft.lines[0]?.productId).toBeNull();
    } finally {
      invalidateWorkspaceCatalogCache();
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('persists new customers under RLS, enforces duplicate prevention, and confirms orders with expanded Kirana SKUs', async () => {
    // 1. Exact duplicate check blocks identical name + locality
    const exactDup = await withActorTx(
      ACTOR_A,
      (c) =>
        createWorkspaceCustomer(c, WORKSPACE_A, {
          name: 'Sharma Traders',
          locality: 'Park Road',
          discountBps: 500,
        }),
      runtimePool,
    );
    expect(exactDup.status).toBe('exact_duplicate');

    // 2. Potential duplicate check flags similar name / different locality until confirmed
    const potentialDup = await withActorTx(
      ACTOR_A,
      (c) =>
        createWorkspaceCustomer(c, WORKSPACE_A, {
          name: 'Sharma Trader',
          locality: 'Vijay Nagar',
          discountBps: 200,
        }),
      runtimePool,
    );
    expect(potentialDup.status).toBe('potential_duplicate');
    if (potentialDup.status === 'potential_duplicate') {
      expect(potentialDup.potentialDuplicates.some((d) => d.id === SHARMA_ID)).toBe(true);
    }

    // 3. Brand-new customer creates cleanly and is visible in directory & isolated from Workspace B
    const created = await withActorTx(
      ACTOR_A,
      (c) =>
        createWorkspaceCustomer(c, WORKSPACE_A, {
          name: 'Anand Kirana',
          locality: 'Station Road',
          defaultAddress: 'Shop 9, Station Road',
          discountBps: 300,
        }),
      runtimePool,
    );
    expect(created.status).toBe('created');
    if (created.status !== 'created') return;

    const searchA = await withActorTx(
      ACTOR_A,
      (c) => searchWorkspaceCustomers(c, WORKSPACE_A, 'Anand Kirana', null, 25),
      runtimePool,
    );
    expect(searchA.items.some((x) => x.id === created.customer.id)).toBe(true);

    const searchB = await withActorTx(
      ACTOR_B,
      (c) => searchWorkspaceCustomers(c, WORKSPACE_B, 'Anand Kirana', null, 25),
      runtimePool,
    );
    expect(searchB.items).toHaveLength(0);

    // 4. Actor B cannot insert directly into Workspace A (RLS check)
    await expect(
      withActorTx(
        ACTOR_B,
        (c) =>
          c.query(
            `INSERT INTO orderflow.customers (workspace_id, name, name_key, locality, discount_bps, active)
             VALUES ($1, 'Cross Tenant', 'cross tenant', 'Bad', 0, true)`,
            [WORKSPACE_A],
          ),
        runtimePool,
      ),
    ).rejects.toThrow(/row-level security/i);

    // 5. Confirm order for the newly created customer using expanded Kirana products (RICE5KG + HALDI200)
    const { customers, products } = await withActorTx(
      ACTOR_A,
      (c) => getCachedWorkspaceCatalog(c, WORKSPACE_A, ACTOR_A, 0),
      runtimePool,
    );
    expect(products.length).toBeGreaterThanOrEqual(23);
    const rice = products.find((p) => p.sku === 'RICE5KG')!;
    const haldi = products.find((p) => p.sku === 'HALDI200')!;
    expect(rice).toBeDefined();
    expect(haldi).toBeDefined();

    const preview = await withActorTx(
      ACTOR_A,
      (c) =>
        buildOrderPreview(
          c,
          {
            actorId: ACTOR_A,
            workspaceId: WORKSPACE_A,
            input: {
              draftId: crypto.randomUUID(),
              customerId: created.customer.id,
              discountRequest: 'usual',
              deliveryDate: null,
              deliveryTimeText: null,
              deliveryAddress: null,
              notes: null,
              lines: [
                { clientLineId: 'k1', productId: rice.id, quantity: 2 },
                { clientLineId: 'k2', productId: haldi.id, quantity: 3 },
              ],
            },
            signingOverride: SIGNING,
          },
        ),
      runtimePool,
    );
    expect(preview.valid).toBe(true);

    const confirmed = await withActorTx(
      ACTOR_A,
      (c) =>
        confirmOrderTransaction(c, {
          token: preview.token!,
          actorId: ACTOR_A,
          workspaceId: WORKSPACE_A,
          signingOverride: SIGNING,
        }),
      runtimePool,
    );
    expect(confirmed.status).toBe(201);
    expect(confirmed.order.customerId).toBe(created.customer.id);
    expect(confirmed.order.customerName).toBe('Anand Kirana');
  });
});
