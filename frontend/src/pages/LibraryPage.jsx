import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { playlistApi } from '../api/playlistApi';
import { getErrorMessage } from '../api/client';
import PageHeader from '../components/layout/PageHeader';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import ErrorState from '../components/ui/ErrorState';
import { CardSkeleton } from '../components/ui/Skeleton';
import PlaylistCard from '../components/playlist/PlaylistCard';
import PlaylistEditorModal from '../components/playlist/PlaylistEditorModal';

export default function LibraryPage() {
  const [tab, setTab] = useState('my');
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const deferredSearch = useDeferredValue(search.trim());
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['playlists', tab, deferredSearch],
    queryFn: () =>
      playlistApi.list({
        page: 1,
        limit: 60,
        filter: tab === 'saved' ? 'saved' : 'my',
        ...(deferredSearch ? { search: deferredSearch } : {}),
      }),
    select: (result) => result?.playlists || [],
  });
  const create = useMutation({
    mutationFn: playlistApi.create,
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['playlists'] });
      setEditorOpen(false);
      toast.success('Playlist created');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: playlistApi.remove,
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['playlists'] });
      toast.success('Playlist deleted');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const playlists = query.data || [];

  return (
    <>
      <PageHeader
        eyebrow="Your collection"
        title="Your library."
        description="Create, curate, and revisit the soundtracks you share."
        action={
          <Button onClick={() => setEditorOpen(true)}>
            <Plus size={17} /> New playlist
          </Button>
        }
      />
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-2" role="tablist" aria-label="Playlist library">
          {[
            { id: 'my', label: 'My playlists' },
            { id: 'saved', label: 'Saved' },
          ].map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                tab === id
                  ? 'bg-white text-ink'
                  : 'border border-white/[.08] text-white/45 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="flex h-11 items-center gap-3 rounded-xl border border-white/[.08] bg-panel px-3.5 focus-within:border-accent/40 sm:w-72">
          <Search size={16} className="text-white/35" />
          <input
            aria-label="Search playlists"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search playlists"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/30"
          />
        </label>
      </div>
      {query.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <CardSkeleton key={n} />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} retry={query.refetch} />
      ) : playlists.length === 0 ? (
        <EmptyState
          title={
            search
              ? 'No matching playlists'
              : tab === 'saved'
                ? 'Nothing saved yet'
                : 'Your library is waiting'
          }
          description={
            search
              ? 'Try another playlist name.'
              : tab === 'saved'
                ? 'Save a public playlist to keep it close at hand.'
                : 'Create a playlist for a mood, a long drive, or whatever is next.'
          }
          action={
            tab === 'my' && !search ? (
              <Button onClick={() => setEditorOpen(true)}>
                <Plus size={16} /> Create playlist
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {playlists.map((playlist, index) => (
            <PlaylistCard
              key={playlist._id || playlist.id}
              playlist={playlist}
              index={index}
              saved={tab === 'saved'}
              onDelete={tab === 'my' ? (id) => remove.mutate(id) : undefined}
            />
          ))}
        </div>
      )}
      {tab === 'my' && (
        <section className="mt-8 flex flex-col gap-4 rounded-2xl border border-violet/15 bg-gradient-to-r from-violet/[.09] to-transparent p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-4">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-violet/15 text-violet">
              <Sparkles size={20} />
            </div>
            <div>
              <p className="font-display font-bold">A playlist for the feeling</p>
              <p className="mt-1 text-sm text-white/45">
                Tell the AI DJ a mood, a place, or a decade. Get a fresh tracklist.
              </p>
            </div>
          </div>
          <Button variant="secondary" as={Link} to="/assistant" className="shrink-0">
            Ask the DJ <Sparkles size={15} />
          </Button>
        </section>
      )}
      <PlaylistEditorModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        onSubmit={(values) => create.mutate(values)}
        isPending={create.isPending}
      />
    </>
  );
}
