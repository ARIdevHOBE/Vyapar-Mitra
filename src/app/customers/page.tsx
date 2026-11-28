import { AppShell } from '@/components/AppShell';
import { CustomersListClient } from '@/components/CustomersListClient';
import { withActorTx } from '@/lib/db';
import { searchWorkspaceCustomers } from '@/lib/orders/catalog';
import { requirePageActor } from '@/lib/page-auth';

export const dynamic = 'force-dynamic';

export default async function CustomersPage() {
  const actor = await requirePageActor('/customers');

  const initial = await withActorTx(actor.userId, (client) =>
    searchWorkspaceCustomers(client, actor.workspaceId, '', null, 25),
  );

  return (
    <AppShell workspaceName={actor.workspaceName} userEmail={actor.email}>
      <CustomersListClient
        initialItems={initial.items}
        initialNextCursor={initial.nextCursor}
      />
    </AppShell>
  );
}
