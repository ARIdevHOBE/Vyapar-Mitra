'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { formatDeliveryDateDisplay } from '@/lib/dates';
import { formatInrPaise, parsePaise } from '@/lib/money';
import {
  formatCustomerConfirmationText,
  formatOrderTimestampKolkata,
  type SavedOrderSnapshot,
} from '@/lib/orders/formatters';
import { CheckCircleIcon, CloseIcon, ErrorCircleIcon } from './AlertIcons';

interface OrderDetailClientProps {
  order: SavedOrderSnapshot;
  justConfirmed: boolean;
}

export function OrderDetailClient({ order, justConfirmed }: OrderDetailClientProps) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const fallbackRef = useRef<HTMLTextAreaElement | null>(null);
  const confirmationText = formatCustomerConfirmationText(order);

  async function handleCopy() {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('Clipboard unavailable');
      }
      await navigator.clipboard.writeText(confirmationText);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('fallback');
      requestAnimationFrame(() => {
        fallbackRef.current?.focus();
        fallbackRef.current?.select();
      });
    }
  }

  function handlePrint() {
    window.print();
  }

  const discountPaise = parsePaise(order.discountPaise);

  return (
    <div className="stack-24">
      {justConfirmed && (
        <div className="alert alert-success no-print" role="status" aria-live="polite">
          <CheckCircleIcon />
          <div className="alert-body">
            <strong>Order confirmed</strong> — Reference{' '}
            <span className="tabular">{order.id}</span>
          </div>
        </div>
      )}

      <div className="row-wrap no-print" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 className="page-title">Sales order</h1>
          <div className="muted-text tabular" style={{ wordBreak: 'break-all' }}>
            Reference: <strong>{order.id}</strong>
          </div>
        </div>

        <div className="row-wrap">
          <button type="button" className="btn btn-primary" onClick={handlePrint}>
            Print order
          </button>
          <button type="button" className="btn btn-secondary" onClick={handleCopy}>
            Copy confirmation
          </button>
          <Link href="/orders/new" className="btn btn-secondary">
            New order
          </Link>
        </div>
      </div>

      {copyStatus === 'copied' && (
        <div className="alert alert-success no-print" role="status" aria-live="polite">
          <CheckCircleIcon />
          <span className="alert-body">Confirmation draft copied to clipboard.</span>
          <button
            type="button"
            className="alert-close"
            aria-label="Dismiss notice"
            onClick={() => setCopyStatus('idle')}
          >
            <CloseIcon />
          </button>
        </div>
      )}

      {copyStatus === 'fallback' && (
        <div className="card stack-16 no-print">
          <div className="alert alert-danger" role="status">
            <ErrorCircleIcon />
            <span className="alert-body">
              Clipboard access was blocked. Copy the customer confirmation text below:
            </span>
          </div>
          <label htmlFor="copy-fallback-text" className="label-text">
            Customer confirmation draft
          </label>
          <textarea
            ref={fallbackRef}
            id="copy-fallback-text"
            className="textarea"
            rows={3}
            readOnly
            value={confirmationText}
          />
        </div>
      )}

      {/* Printable & screen snapshot card */}
      <article className="card stack-24" aria-label="Sales order document">
        <header
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: '16px',
            borderBottom: '1px solid var(--border-subtle)',
            paddingBottom: '16px',
          }}
        >
          <div>
            <div style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
              Sales Order
            </div>
            <h2 style={{ margin: '4px 0 0', fontSize: '22px' }}>{order.workspaceName}</h2>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="muted-text" style={{ fontSize: '13px' }}>
              Confirmed ({'Asia/Kolkata'})
            </div>
            <div style={{ fontWeight: 600 }}>{formatOrderTimestampKolkata(order.createdAt)}</div>
            <div className="muted-text tabular" style={{ fontSize: '12px', marginTop: '4px' }}>
              Ref: {order.id}
            </div>
          </div>
        </header>

        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '16px',
          }}
        >
          <div>
            <div className="label-text">Customer</div>
            <div style={{ fontWeight: 700 }}>{order.customerName}</div>
            <div className="muted-text">{order.customerLocality}</div>
          </div>

          <div>
            <div className="label-text">Delivery</div>
            {order.deliveryDate || order.timeInstruction || order.deliveryAddress ? (
              <div className="stack-16" style={{ gap: '4px' }}>
                {(order.deliveryDate || order.timeInstruction) && (
                  <div>
                    {order.deliveryDate ? formatDeliveryDateDisplay(order.deliveryDate) : ''}
                    {order.deliveryDate && order.timeInstruction ? ' · ' : ''}
                    {order.timeInstruction ?? ''}
                  </div>
                )}
                {order.deliveryAddress && (
                  <div className="muted-text">{order.deliveryAddress}</div>
                )}
              </div>
            ) : (
              <div className="muted-text">Counter pickup / standard</div>
            )}
          </div>
        </section>

        {order.notes && (
          <section>
            <div className="label-text">Notes</div>
            <div>{order.notes}</div>
          </section>
        )}

        <section className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Item</th>
                <th className="num">Qty</th>
                <th className="num">Rate</th>
                <th className="num">Gross</th>
                {discountPaise > 0n && <th className="num">Discount</th>}
                <th className="num">Net</th>
              </tr>
            </thead>
            <tbody>
              {order.lines.map((line) => (
                <tr key={line.id}>
                  <td className="tabular">{line.position}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{line.name}</div>
                    <div className="muted-text" style={{ fontSize: '13px' }}>
                      {line.sku} · {line.variantLabel}
                    </div>
                  </td>
                  <td className="num">
                    {line.quantity} {line.sellUnit}
                  </td>
                  <td className="num">{formatInrPaise(line.unitPricePaise)}</td>
                  <td className="num">{formatInrPaise(line.grossPaise)}</td>
                  {discountPaise > 0n && (
                    <td className="num">-{formatInrPaise(line.discountPaise)}</td>
                  )}
                  <td className="num" style={{ fontWeight: 600 }}>
                    {formatInrPaise(line.netPaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section
          className="print-totals-block"
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <dl
            style={{
              margin: 0,
              width: '100%',
              maxWidth: '320px',
              display: 'grid',
              gridTemplateColumns: '1fr auto',
              gap: '8px 24px',
            }}
          >
            <dt className="muted-text">Subtotal</dt>
            <dd className="num" style={{ margin: 0 }}>
              {formatInrPaise(order.grossPaise)}
            </dd>

            <dt className="muted-text">
              Discount {order.discountBps > 0 ? `(${(order.discountBps / 100).toFixed(2)}%)` : ''}
            </dt>
            <dd className="num" style={{ margin: 0 }}>
              {discountPaise > 0n ? `-${formatInrPaise(order.discountPaise)}` : '₹0.00'}
            </dd>

            <dt style={{ fontWeight: 800, fontSize: '18px', borderTop: '1px solid var(--border)', paddingTop: '8px' }}>
              Total
            </dt>
            <dd
              className="num"
              style={{
                margin: 0,
                fontWeight: 800,
                fontSize: '18px',
                borderTop: '1px solid var(--border)',
                paddingTop: '8px',
              }}
            >
              {formatInrPaise(order.totalPaise)}
            </dd>
          </dl>
        </section>
      </article>
    </div>
  );
}
