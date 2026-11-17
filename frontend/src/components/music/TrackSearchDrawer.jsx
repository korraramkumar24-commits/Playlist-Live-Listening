import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListMusic, Plus, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { musicApi } from '../../api/musicApi';
import { playlistApi } from '../../api/playlistApi';
import { useAuthStore } from '../../store/authStore';
import { getErrorMessage } from '../../api/client';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import ErrorState from '../ui/ErrorState';
import Field from '../ui/Field';
import Modal from '../ui/Modal';
import Skeleton from '../ui/Skeleton';
import TrackCard from './TrackCard';
import { stopPreview } from '../../utils/previewPlayer';

const SEARCH_PAGE_SIZE = 20;

export default function TrackSearchDrawer({
  open,
  onClose,
  onAddToQueue,
  queuePending = false,
  queue = [],
  currentTrack,
  playlistId: targetPlaylistId,
}) {
  const client = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const currentUserId = String(user?._id || user?.id || '');
  const scrollRef = useRef(null);
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [provider, setProvider] = useState('itunes');
  const [type, setType] = useState('track');
  const [playlistTrack, setPlaylistTrack] = useState(null);
  const [playlistId, setPlaylistId] = useState('');
  const [playlistError, setPlaylistError] = useState('');
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const debounceTimer = useRef(null);

  const search = useInfiniteQuery({
    queryKey: ['music-search', provider, type, query],
    queryFn: ({ pageParam = 0 }) =>
      musicApi.search({
        q: query,
        type,
        provider,
        limit: SEARCH_PAGE_SIZE,
        offset: pageParam,
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      const results = lastPage?.results || [];
      const offset = allPages.length * SEARCH_PAGE_SIZE;
      if (results.length < SEARCH_PAGE_SIZE) return undefined;
      if (provider === 'itunes' && offset >= 180) return undefined;
      if (offset >= 1000) return undefined;
      return offset;
    },
    enabled: open && query.trim().length > 1,
    staleTime: 30000,
  });
  const playlists = useQuery({
    queryKey: ['playlists', 'music-add', currentUserId],
    queryFn: async () => {
      const [mine, collaborations] = await Promise.all([
        playlistApi.list({ page: 1, limit: 50, filter: 'my' }),
        playlistApi.list({ page: 1, limit: 50, filter: 'collaborations' }),
      ]);
      const combined = [...(mine?.playlists || []), ...(collaborations?.playlists || [])];
      return combined.filter((playlist, index, all) => {
        const playlistId = String(playlist._id || playlist.id);
        const isOwner =
          String(playlist.owner?._id || playlist.owner?.id || playlist.owner) === currentUserId;
        const isEditor = playlist.collaborators?.some(
          (entry) =>
            String(entry.user?._id || entry.user?.id || entry.user) === currentUserId &&
            entry.role === 'editor'
        );
        return (
          (isOwner || isEditor) &&
          all.findIndex((entry) => String(entry._id || entry.id) === playlistId) === index
        );
      });
    },
    enabled: open && Boolean(playlistTrack) && !targetPlaylistId,
  });
  const addPlaylistMutation = useMutation({
    mutationFn: async ({ track, id }) => {
      const result = await musicApi.track(track.provider, track.externalId);
      const trackId = result?.track?._id || result?._id;
      if (!trackId) {
        throw new Error('This track is not available in the playlist library.');
      }
      return playlistApi.tracks(id, { op: 'add', tracks: [trackId] });
    },
    onMutate: async ({ track, id }) => {
      await client.cancelQueries({ queryKey: ['playlist', id] });
      const previous = client.getQueryData(['playlist', id]);
      if (previous?.tracks) {
        client.setQueryData(['playlist', id], {
          ...previous,
          tracks: [
            ...previous.tracks,
            {
              _id: `optimistic-${track.provider}-${track.externalId}`,
              track: {
                title: track.title,
                artist: track.artist,
                coverUrl: track.artwork || track.coverUrl,
              },
            },
          ],
        });
      }
      return { previous, id };
    },
    onSuccess: (result, { id }) => {
      if (result?.playlist) client.setQueryData(['playlist', id], result.playlist);
      client.invalidateQueries({ queryKey: ['playlists'] });
      client.invalidateQueries({ queryKey: ['playlist', id] });
      setPlaylistTrack(null);
      setPlaylistId('');
      setPlaylistError('');
      toast.success('Track added to your playlist.');
    },
    onError: (error, _variables, context) => {
      if (context?.previous) client.setQueryData(['playlist', context.id], context.previous);
      setPlaylistError(getErrorMessage(error));
    },
  });
  const createPlaylistMutation = useMutation({
    mutationFn: () => playlistApi.create({ name: newPlaylistName.trim(), isPublic: false }),
    onSuccess: (result) => {
      const created = result?.playlist || result;
      const id = created?._id || created?.id;
      if (!id) {
        setPlaylistError('The playlist was created, but its ID was missing from the response.');
        return;
      }
      client.invalidateQueries({ queryKey: ['playlists'] });
      setPlaylistId(id);
      setCreatePlaylistOpen(false);
      setNewPlaylistName('');
      toast.success('Playlist created. Add the track when ready.');
    },
    onError: (error) => setPlaylistError(getErrorMessage(error)),
  });

  useEffect(() => {
    if (open) return;
    window.clearTimeout(debounceTimer.current);
    setInput('');
    setQuery('');
    setPlaylistTrack(null);
    setPlaylistError('');
    setCreatePlaylistOpen(false);
    setNewPlaylistName('');
  }, [open]);
  useEffect(
    () => () => {
      window.clearTimeout(debounceTimer.current);
      stopPreview();
    },
    []
  );

  const allResults = search.data?.pages.flatMap((page) => page?.results || []) || [];
  const rateLimited =
    search.error?.response?.status === 429 ||
    /rate limit|too many requests/i.test(search.error?.message || '');
  const handleScroll = () => {
    const element = scrollRef.current;
    if (
      element &&
      element.scrollHeight - element.scrollTop - element.clientHeight < 160 &&
      search.hasNextPage &&
      !search.isFetchingNextPage
    ) {
      search.fetchNextPage();
    }
  };

  const close = () => {
    window.clearTimeout(debounceTimer.current);
    setPlaylistTrack(null);
    setCreatePlaylistOpen(false);
    stopPreview();
    onClose();
  };

  return (
    <>
      <Modal
        open={open}
        onClose={close}
        title="Find music"
        className="ml-auto flex h-full max-h-none max-w-xl flex-col self-stretch overflow-y-auto rounded-none rounded-l-3xl"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-4">
          <label className="flex h-11 shrink-0 items-center gap-3 rounded-xl border border-white/[.08] bg-black/20 px-3.5 focus-within:border-accent/40">
            <Search size={16} className="text-white/35" />
            <input
              autoFocus
              aria-label="Search music"
              value={input}
              onChange={(event) => {
                const value = event.target.value;
                setInput(value);
                window.clearTimeout(debounceTimer.current);
                debounceTimer.current = window.setTimeout(() => setQuery(value.trim()), 300);
              }}
              placeholder="Search by title, artist, or album..."
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/30"
            />
          </label>
          <div className="grid shrink-0 grid-cols-2 gap-3">
            <Field
              as="select"
              label="Provider"
              value={provider}
              onChange={(event) => setProvider(event.target.value)}
            >
              <option value="itunes">iTunes (no account needed)</option>
              <option value="spotify">Spotify</option>
            </Field>
            <Field
              as="select"
              label="Search for"
              value={type}
              onChange={(event) => setType(event.target.value)}
            >
              <option value="track">Tracks</option>
              <option value="podcast">Podcasts</option>
              <option value="album">Albums</option>
            </Field>
          </div>
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1"
            aria-label="Music search results"
          >
            {playlistError && targetPlaylistId && (
              <p className="rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-3 text-sm text-rose-200">
                {playlistError}
              </p>
            )}
            {query.length < 2 ? (
              <p className="rounded-xl bg-white/[.035] p-4 text-sm text-white/40">
                Search for a track, podcast, or album.
              </p>
            ) : search.isPending ? (
              <div className="space-y-3">
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
              </div>
            ) : search.isLoadingError ? (
              <div className="space-y-3">
                <p className="rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-3 text-sm text-rose-200">
                  {rateLimited
                    ? 'This music provider is rate-limiting searches. Wait a moment, then retry.'
                    : getErrorMessage(search.error)}
                </p>
                <Button variant="secondary" onClick={() => search.refetch()}>
                  Retry search
                </Button>
              </div>
            ) : allResults.length ? (
              <>
                <div className="divide-y divide-white/[.06] overflow-hidden rounded-xl border border-white/[.07]">
                  {allResults.map((track) => {
                    const externalId = track.externalId || track.id;
                    const alreadyQueued = queue.some((item) => {
                      const queued = item.track || item;
                      return (
                        queued.provider === track.provider &&
                        String(queued.externalId) === String(externalId)
                      );
                    });
                    const currentlyPlaying =
                      currentTrack?.provider === track.provider &&
                      String(currentTrack?.externalId || currentTrack?.id) === String(externalId);
                    const normalized = { ...track, externalId };
                    return (
                      <TrackCard
                        key={`${track.provider}:${externalId}`}
                        track={normalized}
                        actions={
                          <div className="flex shrink-0 flex-col gap-1">
                            {type === 'track' && (
                              <Button
                                size="sm"
                                loading={queuePending}
                                disabled={alreadyQueued || currentlyPlaying}
                                onClick={() => onAddToQueue(normalized)}
                              >
                                {currentlyPlaying ? (
                                  'Playing'
                                ) : alreadyQueued ? (
                                  'Queued'
                                ) : (
                                  <>
                                    <Plus size={13} /> Queue
                                  </>
                                )}
                              </Button>
                            )}
                            {type === 'track' && (
                              <button
                                type="button"
                                disabled={
                                  Boolean(targetPlaylistId) && addPlaylistMutation.isPending
                                }
                                onClick={() => {
                                  setPlaylistError('');
                                  if (targetPlaylistId) {
                                    addPlaylistMutation.mutate({
                                      track: normalized,
                                      id: targetPlaylistId,
                                    });
                                  } else {
                                    setPlaylistTrack(normalized);
                                    setPlaylistId('');
                                  }
                                }}
                                className="inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[10px] text-white/50 hover:bg-white/[.06] hover:text-accent"
                              >
                                <ListMusic size={12} />
                                {targetPlaylistId
                                  ? addPlaylistMutation.isPending
                                    ? 'Adding…'
                                    : 'Add to playlist'
                                  : 'Playlist'}
                              </button>
                            )}
                          </div>
                        }
                      />
                    );
                  })}
                </div>
                {search.isFetchingNextPage && (
                  <div className="space-y-2">
                    <Skeleton className="h-16" />
                  </div>
                )}
                {search.isFetchNextPageError && (
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-rose-300/[.06] p-3 text-xs text-rose-200">
                    <span>{getErrorMessage(search.error)}</span>
                    <Button size="sm" variant="secondary" onClick={() => search.fetchNextPage()}>
                      Retry
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <EmptyState title="No results found" description="Try a different title or artist." />
            )}
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(playlistTrack) && !targetPlaylistId}
        onClose={() => setPlaylistTrack(null)}
        title="Add to a playlist"
      >
        {playlists.isPending ? (
          <Skeleton className="h-12" />
        ) : playlists.isError ? (
          <ErrorState error={playlists.error} retry={playlists.refetch} />
        ) : createPlaylistOpen ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              createPlaylistMutation.mutate();
            }}
          >
            <p className="truncate text-sm text-white/55">
              Create a playlist for {playlistTrack?.title}.
            </p>
            <Field
              label="New playlist name"
              value={newPlaylistName}
              onChange={(event) => setNewPlaylistName(event.target.value)}
              maxLength={100}
              required
            />
            {playlistError && (
              <p className="text-sm text-rose-300" role="alert">
                {playlistError}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCreatePlaylistOpen(false)}
              >
                Back
              </Button>
              <Button
                type="submit"
                className="flex-1"
                loading={createPlaylistMutation.isPending}
                disabled={!newPlaylistName.trim()}
              >
                Create playlist
              </Button>
            </div>
          </form>
        ) : playlists.data?.length ? (
          <div className="space-y-4">
            <p className="truncate text-sm text-white/55">
              {playlistTrack?.title} · {playlistTrack?.artist}
            </p>
            <Field
              as="select"
              label="Your playlists"
              value={playlistId}
              onChange={(event) => setPlaylistId(event.target.value)}
            >
              <option value="">Choose a playlist</option>
              {playlists.data.map((playlist) => (
                <option key={playlist._id || playlist.id} value={playlist._id || playlist.id}>
                  {playlist.name}
                </option>
              ))}
            </Field>
            {playlistError && (
              <p className="text-sm text-rose-300" role="alert">
                {playlistError}
              </p>
            )}
            <Button
              loading={addPlaylistMutation.isPending}
              disabled={!playlistId}
              onClick={() => addPlaylistMutation.mutate({ track: playlistTrack, id: playlistId })}
            >
              Add track
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={() => {
                setPlaylistError('');
                setCreatePlaylistOpen(true);
              }}
            >
              <Plus size={15} /> Create a new playlist
            </Button>
          </div>
        ) : (
          <EmptyState
            title="No editable playlists"
            description="Create a playlist in your library before adding tracks."
            action={
              <Button
                onClick={() => {
                  setPlaylistError('');
                  setCreatePlaylistOpen(true);
                }}
              >
                <Plus size={15} /> Create playlist
              </Button>
            }
          />
        )}
      </Modal>
    </>
  );
}
