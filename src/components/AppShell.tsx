'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';

interface AppShellProps {
  workspaceName: string;
  userEmail: string | null;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: '/', label: 'Home' },
  { href: '/orders/new', label: 'New order' },
  { href: '/orders', label: 'Orders' },
  { href: '/catalogue', label: 'Catalogue' },
  { href: '/customers', label: 'Customers' },
];

export function AppShell({ workspaceName, userEmail, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const hasSupabaseAuth = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
    } catch {
      // Proceed to sign-in route regardless.
    } finally {
      router.push('/signin');
      router.refresh();
    }
  }

  function isActive(href: string): boolean {
    if (href === '/') return pathname === '/';
    if (href === '/orders') {
      return pathname === '/orders' || (pathname.startsWith('/orders/') && pathname !== '/orders/new');
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <div className="app-shell">
      {/* Mobile Compact Header */}
      <header className="mobile-topbar no-print">
        <div>
          <strong style={{ fontSize: '18px' }}>OrderFlow</strong>
          <div className="muted-text" style={{ fontSize: '12px' }}>
            {workspaceName}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          aria-expanded={menuOpen}
          aria-controls="mobile-nav-menu"
          onClick={() => setMenuOpen((v) => !v)}
        >
          {menuOpen ? 'Close menu' : 'Menu'}
        </button>
      </header>

      {menuOpen && (
        <nav id="mobile-nav-menu" className="mobile-menu-panel no-print" aria-label="Primary">
          <ul className="nav-list">
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="nav-link"
                  aria-current={isActive(item.href) ? 'page' : undefined}
                  onClick={() => setMenuOpen(false)}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid var(--border-subtle)' }}>
            {userEmail && (
              <div className="muted-text" style={{ marginBottom: '8px' }}>
                {userEmail}
              </div>
            )}
            {hasSupabaseAuth ? (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: '100%' }}
                disabled={signingOut}
                onClick={handleSignOut}
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            ) : (
              <div className="muted-text" style={{ fontSize: '12px' }}>
                Local demo mode
              </div>
            )}
          </div>
        </nav>
      )}

      {/* Desktop Persistent Navigation Rail */}
      <aside className="desktop-rail no-print" aria-label="Workspace navigation">
        <div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--brand-primary)' }}>
            OrderFlow
          </div>
          <div className="muted-text" style={{ fontWeight: 600, marginTop: '4px' }}>
            {workspaceName}
          </div>
        </div>

        <nav aria-label="Primary">
          <ul className="nav-list">
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="nav-link"
                  aria-current={isActive(item.href) ? 'page' : undefined}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div style={{ marginTop: 'auto', paddingTop: '16px', borderTop: '1px solid var(--border-subtle)' }}>
          {userEmail && (
            <div
              className="muted-text"
              style={{ marginBottom: '8px', wordBreak: 'break-word', fontSize: '13px' }}
            >
              {userEmail}
            </div>
          )}
          {hasSupabaseAuth ? (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ width: '100%' }}
              disabled={signingOut}
              onClick={handleSignOut}
            >
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          ) : (
            <div className="muted-text" style={{ fontSize: '12px' }}>
              Local demo mode
            </div>
          )}
        </div>
      </aside>

      <main className="main-area">{children}</main>
    </div>
  );
}
