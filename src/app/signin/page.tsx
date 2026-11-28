import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { SignInForm } from '@/components/SignInForm';
import { isSupabaseConfigured } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default function SignInPage() {
  if (!isSupabaseConfigured()) {
    redirect('/');
  }

  return (
    <Suspense fallback={<div className="main-area">Loading sign in…</div>}>
      <SignInForm />
    </Suspense>
  );
}
