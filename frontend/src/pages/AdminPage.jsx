import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Activity, AlertTriangle, CircleDollarSign, Radio, Users } from 'lucide-react';
import { adminApi } from '../api/adminApi';
import PageHeader from '../components/layout/PageHeader';
import ErrorState from '../components/ui/ErrorState';
import Skeleton from '../components/ui/Skeleton';
import { formatCount, formatCurrency } from '../utils/formatters';

export default function AdminPage() {
  const [tab, setTab] = useState('users');
  const stats = useQuery({ queryKey: ['admin-stats'], queryFn: adminApi.stats });
  const list = useQuery({
    queryKey: ['admin-list', tab],
    queryFn: () =>
      tab === 'users'
        ? adminApi.users({ page: 1, limit: 20 })
        : tab === 'rooms'
          ? adminApi.rooms({ page: 1, limit: 20 })
          : tab === 'reports'
            ? adminApi.reports({ page: 1, limit: 20 })
            : adminApi.payouts({ page: 1, limit: 20 }),
  });
  const summary = stats.data || {};
  const statsCards = [
    ['Users', formatCount(summary.users || summary.totalUsers), Users],
    ['Live rooms', formatCount(summary.liveRooms || summary.rooms), Radio],
    ['Listeners online', formatCount(summary.listenersNow || summary.activeListeners), Activity],
    [
      'Tips volume',
      formatCurrency(summary.tipsVolumePaise || summary.totalTipsPaise),
      CircleDollarSign,
    ],
    ['Open reports', formatCount(summary.openReports), AlertTriangle],
  ];
  const rows =
    list.data?.users || list.data?.rooms || list.data?.reports || list.data?.payouts || [];
  return (
    <>
      <PageHeader
        eyebrow="Platform operations"
        title="Admin overview."
        description="A quick look at the community and the things that need attention."
      />
      {stats.isError ? (
        <ErrorState error={stats.error} retry={stats.refetch} />
      ) : stats.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {statsCards.map(([label]) => (
            <Skeleton className="h-28" key={label} />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {statsCards.map(([label, value, Icon]) => (
            <div key={label} className="rounded-2xl border border-white/[.07] bg-panel p-4">
              <div className="flex justify-between text-xs text-white/45">
                <span>{label}</span>
                <Icon size={16} className="text-accent" />
              </div>
              <p className="mt-4 font-display text-2xl font-extrabold">{value ?? '—'}</p>
            </div>
          ))}
        </div>
      )}
      <section className="mt-7 overflow-hidden rounded-2xl border border-white/[.07] bg-panel">
        <div className="flex gap-2 overflow-x-auto border-b border-white/[.06] p-4">
          {['users', 'rooms', 'reports', 'payouts'].map((item) => (
            <button
              key={item}
              onClick={() => setTab(item)}
              className={`rounded-lg px-4 py-2 text-sm font-semibold capitalize ${tab === item ? 'bg-white text-ink' : 'text-white/45 hover:bg-white/[.05] hover:text-white'}`}
            >
              {item}
            </button>
          ))}
        </div>
        {list.isPending ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : list.isError ? (
          <div className="p-5">
            <ErrorState error={list.error} retry={list.refetch} />
          </div>
        ) : (
          <div className="divide-y divide-white/[.05]">
            {rows.length ? (
              rows.map((row, index) => (
                <div key={row._id || index} className="flex items-center gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {row.name ||
                        row.title ||
                        row.reason ||
                        row.user?.username ||
                        'Platform record'}
                    </p>
                    <p className="mt-1 truncate text-xs text-white/40">
                      {row.email ||
                        row.status ||
                        row.description ||
                        (row.createdAt && new Date(row.createdAt).toLocaleDateString())}
                    </p>
                  </div>
                  <span className="rounded-lg bg-white/[.05] px-2.5 py-1 text-xs text-white/45">
                    {row.role || row.status || row.type || '—'}
                  </span>
                </div>
              ))
            ) : (
              <div className="p-5 text-sm text-white/40">No {tab} to show.</div>
            )}
          </div>
        )}
      </section>
    </>
  );
}
