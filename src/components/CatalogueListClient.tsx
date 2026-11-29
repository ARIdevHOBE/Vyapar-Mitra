'use client';

import { useRef, useState, type FormEvent } from 'react';
import type { ProductRecord } from '@/lib/intelligence/resolver';
import { formatInrPaise } from '@/lib/money';
import { CloseIcon, ErrorCircleIcon } from './AlertIcons';

interface CatalogueListClientProps {
  initialItems: ProductRecord[];
  initialNextCursor: string | null;
}

export function CatalogueListClient({
  initialItems,
  initialNextCursor,
}: CatalogueListClientProps) {
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [items, setItems] = useState<ProductRecord[]>(initialItems);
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

      const res = await fetch(`/api/products?${params.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        setError('Unable to load catalogue.');
        return;
      }
      const data = (await res.json()) as {
        items: ProductRecord[];
        nextCursor: string | null;
      };
      setItems((prev) => (append ? [...prev, ...data.items] : data.items));
      setNextCursor(data.nextCursor);
      setActiveQuery(q.trim());
    } catch {
      setError('Connection error while searching catalogue.');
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
        <h1 className="page-title">Catalogue</h1>
        <p className="muted-text" style={{ margin: 0 }}>
          Read-only workspace SKUs, prices, and current stock balances.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="row-wrap" role="search">
        <div style={{ flex: '1 1 260px', maxWidth: '420px' }}>
          <label htmlFor="catalogue-search" className="sr-only">
            Search catalogue by name, SKU, or alias
          </label>
          <input
            ref={searchInputRef}
            id="catalogue-search"
            type="search"
            className="input"
            placeholder="Search by product name, SKU, or alias"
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
        Showing {items.length} {items.length === 1 ? 'item' : 'items'}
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
            No matching products found.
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
                  <th>SKU</th>
                  <th>Product</th>
                  <th>Selling unit</th>
                  <th className="num">Unit price</th>
                  <th className="num">On hand</th>
                </tr>
              </thead>
              <tbody>
                {items.map((product) => (
                  <tr key={product.id}>
                    <td>
                      <span className="badge">{product.sku}</span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{product.name}</div>
                      <div className="muted-text" style={{ fontSize: '13px' }}>
                        {product.variantLabel}
                        {product.aliases.length > 0
                          ? ` · Aliases: ${product.aliases.join(', ')}`
                          : ''}
                      </div>
                    </td>
                    <td>{product.sellUnit}</td>
                    <td className="num">{formatInrPaise(product.unitPricePaise)}</td>
                    <td className="num">{product.onHand ?? '—'}</td>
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
