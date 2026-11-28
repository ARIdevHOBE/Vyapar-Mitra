import { AppShell } from '@/components/AppShell';
import { OrderWorkbench } from '@/components/order/OrderWorkbench';
import { withActorTx } from '@/lib/db';
import {
  listActiveWorkspaceCustomers,
  listActiveWorkspaceProducts,
} from '@/lib/orders/catalog';
import { requirePageActor } from '@/lib/page-auth';

export const dynamic = 'force-dynamic';

export default async function NewOrderPage() {
  const actor = await requirePageActor('/orders/new');

  const { customers, products } = await withActorTx(actor.userId, async (client) => {
    const [custs, prods] = await Promise.all([
      listActiveWorkspaceCustomers(client, actor.workspaceId),
      listActiveWorkspaceProducts(client, actor.workspaceId),
    ]);
    return { customers: custs, products: prods };
  });

  return (
    <AppShell workspaceName={actor.workspaceName} userEmail={actor.email}>
      <OrderWorkbench
        workspaceName={actor.workspaceName}
        initialCustomers={customers}
        initialProducts={products}
      />
    </AppShell>
  );
}
