'use client';

import { useRef, useState, type FormEvent } from 'react';
import type { CustomerRecord } from '@/lib/intelligence/resolver';
import { CloseIcon, ErrorCircleIcon } from './AlertIcons';

interface CustomersListClientProps {
  initialItems: CustomerRecord[];
  initialNextCursor: string | null;
}

export function CustomersListClient({
  initialItems,
  initialNextCursor,
}: CustomersListClientProps) {
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [items, setItems] = useState<CustomerRecord[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  async function runSearch(q: string, cursor: string | null = null, append = false) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (cursor) params.set('cursor', cursor);

      const res = await fetch(`/api/customers?${params.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        setError('Unable to load customers.');
        return;
      }
      const data = (await res.json()) as {
        items: CustomerRecord[];
        nextCursor: string | null;
      };
      setItems((prev) => (append ? [...prev, ...data.items] : data.items));
      setNextCursor(data.nextCursor);
      setActiveQuery(q.trim());
    } catch {
      setError('Connection error while searching customers.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void runSearch(query, null, false);
  }

  function handleClear() {
    setQuery('');
    void runSearch('', null, false);
    searchInputRef.current?.focus();
  }

  return (
    <div className="stack-24">
      <div>
        <h1 className="page-title">Customers</h1>
        <p className="muted-text" style={{ margin: 0 }}>
          Workspace customers, localities, default addresses, and usual discounts.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="row-wrap" role="search">
        <div style={{ flex: '1 1 260px', maxWidth: '420px' }}>
          <label htmlFor="customer-search" className="sr-only">
            Search customers by name or locality
          </label>
          <input
            ref={searchInputRef}
            id="customer-search"
            type="search"
            className="input"
            placeholder="Search by customer name or locality"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? 'Searching…' : 'Search'}
        </button>
        {(query || activeQuery) && (
          <button type="button" className="btn btn-secondary" onClick={handleClear}>
            Clear search
          </button>
        )}
      </form>

      <div className="muted-text" aria-live="polite">
        Showing {items.length} {items.length === 1 ? 'customer' : 'customers'}
        {activeQuery ? ` for “${activeQuery}”` : ''}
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
            No matching customers found.
          </p>
          {activeQuery && (
            <div>
              <button type="button" className="btn btn-secondary" onClick={handleClear}>
                Clear search
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="card stack-16">
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Locality</th>
                  <th>Default address</th>
                  <th className="num">Usual discount</th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 600 }}>{c.name}</td>
                    <td>{c.locality}</td>
                    <td className="muted-text">{c.defaultAddress ?? '—'}</td>
                    <td className="num">{(c.discountBps / 100).toFixed(2)}%</td>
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
                onClick={() => void runSearch(activeQuery, nextCursor, true)}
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
