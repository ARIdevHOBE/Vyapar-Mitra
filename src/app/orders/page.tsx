import { AppShell } from '@/components/AppShell';
import { OrdersListClient } from '@/components/OrdersListClient';
import { withActorTx } from '@/lib/db';
import { listWorkspaceOrders } from '@/lib/orders/catalog';
import { requirePageActor } from '@/lib/page-auth';

export const dynamic = 'force-dynamic';

export default async function OrdersPage() {
  const actor = await requirePageActor('/orders');

  const initial = await withActorTx(actor.userId, (client) =>
    listWorkspaceOrders(client, actor.workspaceId, null, 25),
  );

  return (
    <AppShell workspaceName={actor.workspaceName} userEmail={actor.email}>
      <OrdersListClient
        initialItems={initial.items}
        initialNextCursor={initial.nextCursor}
      />
    </AppShell>
  );
}
