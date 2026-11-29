'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { formatInrPaise } from '@/lib/money';
import type { OrderSummaryRow } from '@/lib/orders/catalog';
import { formatOrderTimestampKolkata } from '@/lib/orders/formatters';
import { CloseIcon, ErrorCircleIcon } from './AlertIcons';

interface OrdersListClientProps {
  initialItems: OrderSummaryRow[];
  initialNextCursor: string | null;
}

export function OrdersListClient({
  initialItems,
  initialNextCursor,
}: OrdersListClientProps) {
  const [items, setItems] = useState<OrderSummaryRow[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstNewRowRef = useRef<HTMLAnchorElement | null>(null);
  const prevLenRef = useRef<number>(initialItems.length);

  async function loadNextPage() {
    if (!nextCursor || loading) return;
    setLoading(true);
    setError(null);
    prevLenRef.current = items.length;
    try {
      const res = await fetch(`/api/orders?cursor=${encodeURIComponent(nextCursor)}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        setError('Unable to load more orders. Try again.');
        return;
      }
      const data = (await res.json()) as {
        items: OrderSummaryRow[];
        nextCursor: string | null;
      };
      setItems((prev) => [...prev, ...data.items]);
      setNextCursor(data.nextCursor);
      requestAnimationFrame(() => {
        firstNewRowRef.current?.focus();
      });
    } catch {
      setError('Connection error while loading orders.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="stack-24">
      <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 className="page-title">Orders</h1>
          <p className="muted-text" style={{ margin: 0 }}>
            Showing {items.length} confirmed {items.length === 1 ? 'order' : 'orders'}
          </p>
        </div>
        <Link href="/orders/new" className="btn btn-primary btn-full-mobile">
          New order
        </Link>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <ErrorCircleIcon />
          <span className="alert-body">{error}</span>
          <button
            type="button"
            className="alert-close"
            aria-label="Dismiss error"
            onClick={() => setError(null)}
          >
            <CloseIcon />
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="card stack-16 reading-width">
          <p className="muted-text" style={{ margin: 0 }}>
            Your first confirmed order will appear here.
          </p>
          <div>
            <Link href="/orders/new" className="btn btn-primary">
              New order
            </Link>
          </div>
        </div>
      ) : (
        <div className="card stack-16">
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Customer</th>
                  <th>Confirmed</th>
                  <th className="num">Lines</th>
                  <th className="num">Total</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((order, idx) => (
                  <tr key={order.id}>
                    <td className="tabular" style={{ fontSize: '13px', wordBreak: 'break-all' }}>
                      {order.id}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{order.customerName}</div>
                      <div className="muted-text" style={{ fontSize: '13px' }}>
                        {order.customerLocality}
                      </div>
                    </td>
                    <td className="muted-text">{formatOrderTimestampKolkata(order.createdAt)}</td>
                    <td className="num">{order.lineCount}</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatInrPaise(order.totalPaise)}
                    </td>
                    <td>
                      <Link
                        ref={idx === prevLenRef.current && idx > 0 ? firstNewRowRef : undefined}
                        href={`/orders/${order.id}`}
                        className="btn btn-secondary"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {nextCursor && (
            <div>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={loading}
                onClick={loadNextPage}
              >
                {loading ? 'Loading…' : 'Next page'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
