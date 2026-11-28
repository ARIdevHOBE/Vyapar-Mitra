import { AppShell } from '@/components/AppShell';
import { CatalogueListClient } from '@/components/CatalogueListClient';
import { withActorTx } from '@/lib/db';
import { searchWorkspaceProducts } from '@/lib/orders/catalog';
import { requirePageActor } from '@/lib/page-auth';

export const dynamic = 'force-dynamic';

export default async function CataloguePage() {
  const actor = await requirePageActor('/catalogue');

  const initial = await withActorTx(actor.userId, (client) =>
    searchWorkspaceProducts(client, actor.workspaceId, '', null, 25),
  );

  return (
    <AppShell workspaceName={actor.workspaceName} userEmail={actor.email}>
      <CatalogueListClient
        initialItems={initial.items}
        initialNextCursor={initial.nextCursor}
      />
    </AppShell>
  );
}
