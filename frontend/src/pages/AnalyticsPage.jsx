import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, Clock3, Headphones, Users } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { analyticsApi } from '../api/analyticsApi';
import PageHeader from '../components/layout/PageHeader';
import ErrorState from '../components/ui/ErrorState';
import Skeleton from '../components/ui/Skeleton';
import EmptyState from '../components/ui/EmptyState';
import { formatCount, formatTime } from '../utils/formatters';

const chartColors = ['#c7f36b', '#aa91ff', '#ffb98b', '#86d8ff'];

export default function AnalyticsPage() {
  const [range, setRange] = useState('30d');
  const query = useQuery({ queryKey: ['analytics', range], queryFn: () => analyticsApi.me(range) });
  const data = query.data || {};
  const chart = data.dailyListening || data.listeningByDay || data.daily || [];
  const rows = Array.isArray(chart)
    ? chart.map((entry) => ({
        day: entry.date || entry.day || '',
        minutes: entry.durationMin || entry.minutes || Math.round((entry.durationSec || 0) / 60),
      }))
    : [];
  const listenTime = data.totalListeningSec ?? data.totalListenTimeSec ?? data.listenTimeSec ?? 0;

  return (
    <>
      <PageHeader
        eyebrow="Your year in sound"
        title="The way you listen."
        description="Little patterns, late-night loops, and rooms that stayed with you."
        action={
          <div className="flex rounded-xl border border-white/[.08] bg-white/[.03] p-1">
            {[
              ['7d', '7 days'],
              ['30d', '30 days'],
              ['all', 'All time'],
            ].map(([key, label]) => (
              <button
                key={key}
                onClick={() => setRange(key)}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${range === key ? 'bg-white text-ink' : 'text-white/45 hover:text-white'}`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />
      {query.isError ? (
        <ErrorState error={query.error} retry={query.refetch} />
      ) : query.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((index) => (
            <Skeleton key={index} className="h-32" />
          ))}
        </div>
      ) : (
        <div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                label: 'Listening time',
                value: formatTime(listenTime * 1000),
                icon: Clock3,
                color: 'text-accent',
                note: 'time spent with music',
              },
              {
                label: 'Rooms joined',
                value: formatCount(data.roomsJoined || data.roomCount || 0),
                icon: Users,
                color: 'text-violet',
                note: 'shared listening sessions',
              },
              {
                label: 'Tracks played',
                value: formatCount(data.tracksPlayed || data.totalTracks || 0),
                icon: Headphones,
                color: 'text-[#ffb98b]',
                note: 'songs in your rotation',
              },
              {
                label: 'Top genre',
                value: data.topGenres?.[0]?.genre || data.topGenres?.[0]?.name || '—',
                icon: Activity,
                color: 'text-[#86d8ff]',
                note: 'your most-played sound',
              },
            ].map(({ label, value, icon: Icon, color, note }) => (
              <article key={label} className="rounded-2xl border border-white/[.07] bg-panel p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-white/45">{label}</p>
                  <Icon size={17} className={color} />
                </div>
                <p className="mt-4 font-display text-3xl font-extrabold">{value}</p>
                <p className="mt-1 text-xs text-white/30">{note}</p>
              </article>
            ))}
          </div>
          <div className="mt-5 grid gap-5 xl:grid-cols-[1.4fr_.8fr]">
            <section className="rounded-2xl border border-white/[.07] bg-panel p-5 sm:p-6">
              <div className="mb-6">
                <p className="text-xs font-bold uppercase tracking-[.2em] text-white/35">
                  Your rhythm
                </p>
                <h2 className="mt-1 font-display text-xl font-bold">Listening over time</h2>
              </div>
              {rows.length ? (
                <div className="h-[270px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={rows} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="listeningFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#c7f36b" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#c7f36b" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="#ffffff0d" vertical={false} />
                      <XAxis
                        dataKey="day"
                        tick={{ fill: '#74747e', fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        tick={{ fill: '#74747e', fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          background: '#202027',
                          border: '1px solid #ffffff1a',
                          borderRadius: 12,
                          color: 'white',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="minutes"
                        stroke="#c7f36b"
                        strokeWidth={2.5}
                        fill="url(#listeningFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState
                  title="Your listening story starts here"
                  description="Listen in a room and we'll map the moments over time."
                />
              )}
            </section>
            <section className="rounded-2xl border border-white/[.07] bg-panel p-5 sm:p-6">
              <div className="mb-5">
                <p className="text-xs font-bold uppercase tracking-[.2em] text-white/35">
                  In rotation
                </p>
                <h2 className="mt-1 font-display text-xl font-bold">Top artists</h2>
              </div>
              {(data.topArtists || []).length ? (
                <div className="space-y-4">
                  {data.topArtists.slice(0, 6).map((artist, index) => (
                    <div
                      key={artist.name || artist.artist || index}
                      className="flex items-center gap-3"
                    >
                      <span className="w-5 text-xs text-white/30">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <div className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-violet/50 to-accent/30 text-sm font-bold">
                        {(artist.name || artist.artist || '?')[0]}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {artist.name || artist.artist}
                        </p>
                        <p className="text-xs text-white/35">
                          {artist.plays || artist.count || 0} plays
                        </p>
                      </div>
                      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/10">
                        <span
                          style={{
                            width: `${Math.max(12, 100 - index * 14)}%`,
                            background: chartColors[index % chartColors.length],
                          }}
                          className="block h-full rounded-full"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="The artists are waiting"
                  description="More listening brings your favorites into focus."
                />
              )}
            </section>
          </div>
        </div>
      )}
    </>
  );
}
