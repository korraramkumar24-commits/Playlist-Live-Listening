import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Headphones, ListMusic, Radio, Sparkles } from 'lucide-react';
import { authApi } from '../api/authApi';
import Avatar from '../components/ui/Avatar';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import ErrorState from '../components/ui/ErrorState';
import Skeleton from '../components/ui/Skeleton';
import { formatCount } from '../utils/formatters';

export default function PublicProfilePage() {
  const { id } = useParams();
  const profileQuery = useQuery({
    queryKey: ['public-profile', id],
    queryFn: () => authApi.publicProfile(id),
    select: (result) => result?.profile || result?.user || result,
    enabled: Boolean(id),
  });
  const profile = profileQuery.data;

  return (
    <main className="min-h-screen bg-ink px-4 py-8 text-white sm:px-8">
      <div className="mx-auto max-w-4xl">
        <Link
          to="/auth/login"
          className="mb-8 inline-flex items-center gap-2 text-sm text-white/50 hover:text-white"
        >
          <Headphones size={17} /> SideStage
        </Link>
        {profileQuery.isPending ? (
          <div className="space-y-5">
            <Skeleton className="h-56 rounded-3xl" />
            <Skeleton className="h-32 rounded-2xl" />
          </div>
        ) : profileQuery.isError ? (
          <ErrorState error={profileQuery.error} retry={profileQuery.refetch} />
        ) : !profile ? (
          <EmptyState
            title="Profile unavailable"
            description="This listener’s profile may have been removed or made unavailable."
          />
        ) : (
          <>
            <section className="relative overflow-hidden rounded-3xl border border-white/[.08] bg-panel p-6 sm:p-10">
              <div className="absolute -right-16 -top-24 h-64 w-64 rounded-full bg-violet/15 blur-[80px]" />
              <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center">
                <Avatar
                  src={profile.avatar}
                  name={profile.name}
                  size="lg"
                  className="!h-24 !w-24 text-2xl sm:!h-28 sm:!w-28"
                />
                <div className="min-w-0 flex-1">
                  <Badge variant="purple">
                    <Sparkles size={12} className="mr-1" /> Listener
                  </Badge>
                  <h1 className="mt-3 truncate font-display text-3xl font-extrabold sm:text-4xl">
                    {profile.name}
                  </h1>
                  <p className="mt-1 text-sm text-white/45">@{profile.username}</p>
                  {profile.bio && (
                    <p className="mt-4 max-w-2xl whitespace-pre-wrap text-sm leading-relaxed text-white/65">
                      {profile.bio}
                    </p>
                  )}
                </div>
                <Button as={Link} to="/auth/register" variant="outline" className="shrink-0">
                  Join SideStage
                </Button>
              </div>
            </section>

            <section className="mt-5 grid gap-4 sm:grid-cols-3">
              {[
                {
                  label: 'Public playlists',
                  value: profile.stats?.publicPlaylistsCount || 0,
                  icon: ListMusic,
                },
                {
                  label: 'Live rooms hosted',
                  value: profile.stats?.hostedRoomsCount || 0,
                  icon: Radio,
                },
                {
                  label: 'Listening since',
                  value: profile.createdAt ? new Date(profile.createdAt).getFullYear() : '—',
                  icon: CalendarDays,
                },
              ].map(({ label, value, icon: Icon }) => (
                <article key={label} className="rounded-2xl border border-white/[.07] bg-panel p-5">
                  <div className="flex items-center gap-2 text-sm text-white/45">
                    <Icon size={16} /> {label}
                  </div>
                  <p className="mt-4 font-display text-3xl font-extrabold">
                    {typeof value === 'number' ? formatCount(value) : value}
                  </p>
                </article>
              ))}
            </section>

            <section className="mt-5 rounded-2xl border border-white/[.07] bg-panel p-6">
              <h2 className="font-display text-xl font-bold">Favorite genres</h2>
              {profile.favoriteGenres?.length ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {profile.favoriteGenres.map((genre) => (
                    <Badge key={genre} variant="pink">
                      {genre}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-sm text-white/45">No favorite genres shared yet.</p>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
