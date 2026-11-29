'use client';

import { useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { CloseIcon, ErrorCircleIcon } from './AlertIcons';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';

function sanitizeNextPath(raw: string | null): string {
  if (!raw) return '/';
  if (raw.startsWith('/') && !raw.startsWith('//')) {
    return raw;
  }
  return '/';
}

export function SignInForm() {
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get('next'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('Enter your workspace email and password.');
      return;
    }

    setSubmitting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setErrorMessage('Invalid email or password.');
        setSubmitting(false);
        return;
      }

      window.location.assign(nextPath);
    } catch {
      setErrorMessage('Unable to sign in right now. Try again.');
      setSubmitting(false);
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div className="card" style={{ width: '100%', maxWidth: '420px' }}>
        <div className="stack-24">
          <div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--brand-primary)' }}>
              OrderFlow
            </div>
            <h1 className="page-title" style={{ marginTop: '4px' }}>
              Sign in
            </h1>
            <p className="muted-text" style={{ margin: 0 }}>
              Speak an Order. Run a Business.
            </p>
          </div>

          {errorMessage && (
            <div className="alert alert-danger" role="alert">
              <ErrorCircleIcon />
              <span className="alert-body">{errorMessage}</span>
              <button
                type="button"
                className="alert-close"
                aria-label="Dismiss error"
                onClick={() => setErrorMessage(null)}
              >
                <CloseIcon />
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="stack-16" noValidate>
            <div>
              <label htmlFor="signin-email" className="label-text">
                Email
                <span className="required-star" aria-hidden="true">*</span>
              </label>
              <input
                id="signin-email"
                name="email"
                type="email"
                autoComplete="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div>
              <label htmlFor="signin-password" className="label-text">
                Password
                <span className="required-star" aria-hidden="true">*</span>
              </label>
              <input
                id="signin-password"
                name="password"
                type="password"
                autoComplete="current-password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={submitting}
            >
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
