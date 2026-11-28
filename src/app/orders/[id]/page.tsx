import Link from 'next/link';
import { z } from 'zod';
import { AppShell } from '@/components/AppShell';
import { OrderDetailClient } from '@/components/OrderDetailClient';
import { withActorTx } from '@/lib/db';
import { getWorkspaceOrderById } from '@/lib/orders/catalog';
import { requirePageActor } from '@/lib/page-auth';

export const dynamic = 'force-dynamic';

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ confirmed?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const actor = await requirePageActor(`/orders/${id}`);

  const validId = z.string().uuid().safeParse(id).success;
  const order = validId
    ? await withActorTx(actor.userId, (client) =>
        getWorkspaceOrderById(client, actor.workspaceId, id),
      )
    : null;

  return (
    <AppShell workspaceName={actor.workspaceName} userEmail={actor.email}>
      {!order ? (
        <div className="card stack-16 reading-width">
          <h1 className="page-title">Order not found</h1>
          <p className="muted-text" style={{ margin: 0 }}>
            This order reference does not exist in your workspace.
          </p>
          <div>
            <Link href="/orders" className="btn btn-primary">
              Back to orders
            </Link>
          </div>
        </div>
      ) : (
        <OrderDetailClient order={order} justConfirmed={sp.confirmed === '1'} />
      )}
    </AppShell>
  );
}
