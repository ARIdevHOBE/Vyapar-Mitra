import { redirect } from 'next/navigation';
import { requireAuthenticatedActor, type AuthenticatedActor } from './auth';

export async function requirePageActor(returnPath: string): Promise<AuthenticatedActor> {
  try {
    return await requireAuthenticatedActor();
  } catch {
    const safeNext = returnPath.startsWith('/') ? returnPath : '/';
    redirect(`/signin?next=${encodeURIComponent(safeNext)}`);
  }
}
