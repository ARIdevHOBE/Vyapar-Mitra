import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { withActorTx } from '@/lib/db';
import { formatInrPaise } from '@/lib/money';
import { getTodayOrderCount, listWorkspaceOrders } from '@/lib/orders/catalog';
import { formatOrderTimestampKolkata } from '@/lib/orders/formatters';
import { requirePageActor } from '@/lib/page-auth';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const actor = await requirePageActor('/');

  const { todayCount, recentOrders } = await withActorTx(actor.userId, async (client) => {
    const [count, list] = await Promise.all([
      getTodayOrderCount(client, actor.workspaceId),
      listWorkspaceOrders(client, actor.workspaceId, null, 10),
    ]);
    return { todayCount: count, recentOrders: list.items };
  });

  return (
    <AppShell workspaceName={actor.workspaceName} userEmail={actor.email}>
      <div className="stack-24 reading-width">
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <div>
            <h1 className="page-title">{actor.workspaceName}</h1>
            <p className="muted-text" style={{ margin: 0 }}>
              Speak an order with Wispr Flow, review stock and totals, and confirm.
            </p>
          </div>
          <Link href="/orders/new" className="btn btn-primary btn-full-mobile">
            New order
          </Link>
        </div>

        <section className="card" aria-labelledby="today-summary-heading">
          <h2 id="today-summary-heading" className="section-title">
            Today ({actor.timezone})
          </h2>
          <div style={{ fontSize: '32px', fontWeight: 800 }} className="tabular">
            {todayCount}
          </div>
          <div className="muted-text">
            {todayCount === 1 ? 'Confirmed order today' : 'Confirmed orders today'}
          </div>
        </section>

        <section className="card" aria-labelledby="recent-orders-heading">
          <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '12px' }}>
            <h2 id="recent-orders-heading" className="section-title" style={{ margin: 0 }}>
              Recent confirmed orders
            </h2>
            {recentOrders.length > 0 && (
              <Link href="/orders" className="btn btn-link">
                View all orders
              </Link>
            )}
          </div>

          {recentOrders.length === 0 ? (
            <div className="stack-16">
              <p className="muted-text" style={{ margin: 0 }}>
                Your first confirmed order will appear here.
              </p>
              <div>
                <Link href="/orders/new" className="btn btn-secondary">
                  Start your first order
                </Link>
              </div>
            </div>
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Time</th>
                    <th className="num">Lines</th>
                    <th className="num">Total</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{order.customerName}</div>
                        <div className="muted-text" style={{ fontSize: '13px' }}>
                          {order.customerLocality}
                        </div>
                      </td>
                      <td className="muted-text">{formatOrderTimestampKolkata(order.createdAt)}</td>
                      <td className="num">{order.lineCount}</td>
                      <td className="num" style={{ fontWeight: 600 }}>
                        {formatInrPaise(order.totalPaise)}
                      </td>
                      <td>
                        <Link href={`/orders/${order.id}`} className="btn btn-secondary">
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
