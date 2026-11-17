import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { arrayMove } from '@dnd-kit/sortable';
import {
  ArrowLeft,
  GripVertical,
  ListMusic,
  Music2,
  Pencil,
  Plus,
  Save,
  Trash2,
  Users,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { playlistApi } from '../api/playlistApi';
import { getErrorMessage } from '../api/client';
import { useAuthStore } from '../store/authStore';
import PageHeader from '../components/layout/PageHeader';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import ErrorState from '../components/ui/ErrorState';
import Field from '../components/ui/Field';
import Modal from '../components/ui/Modal';
import Skeleton from '../components/ui/Skeleton';
import PlaylistEditorModal from '../components/playlist/PlaylistEditorModal';
import TrackSearchDrawer from '../components/music/TrackSearchDrawer';

function SortableTrack({ item, index, canEdit, onRemove }) {
  const track = item.track || item;
  const id = String(item._id || item.id);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: !canEdit,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center gap-3 border-b border-white/[.05] px-3 py-3 last:border-0 sm:px-4 ${
        isDragging ? 'z-10 bg-white/[.07]' : ''
      }`}
    >
      {canEdit ? (
        <button
          type="button"
          aria-label={`Reorder ${track.title || 'track'}`}
          className="touch-none rounded-md p-1 text-white/35 hover:bg-white/[.06] hover:text-white"
          {...attributes}
          {...listeners}
        >
          <GripVertical size={17} />
        </button>
      ) : (
        <span className="w-5 text-center text-xs text-white/35">{index + 1}</span>
      )}
      {track.coverUrl || track.artwork ? (
        <img
          src={track.coverUrl || track.artwork}
          alt=""
          className="h-11 w-11 rounded-lg object-cover"
        />
      ) : (
        <div className="grid h-11 w-11 place-items-center rounded-lg bg-white/[.05] text-white/35">
          <Music2 size={18} />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{track.title || 'Unknown track'}</p>
        <p className="truncate text-xs text-white/40">{track.artist || 'Unknown artist'}</p>
      </div>
      {canEdit && (
        <button
          type="button"
          aria-label={`Remove ${track.title || 'track'} from playlist`}
          onClick={() => onRemove(id)}
          className="rounded-lg p-2 text-white/30 hover:bg-rose-400/10 hover:text-rose-300"
        >
          <Trash2 size={16} />
        </button>
      )}
    </div>
  );
}

export default function PlaylistPage() {
  const { playlistId } = useParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const [editorOpen, setEditorOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [collaboratorId, setCollaboratorId] = useState('');
  const [collaboratorRole, setCollaboratorRole] = useState('editor');
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const query = useQuery({
    queryKey: ['playlist', playlistId],
    queryFn: async () => {
      const result = await playlistApi.detail(playlistId);
      return result?.playlist || result;
    },
  });
  const playlist = query.data;
  const tracks = useMemo(() => playlist?.tracks || [], [playlist?.tracks]);
  const userId = String(user?._id || user?.id || '');
  const ownerId = String(playlist?.owner?._id || playlist?.owner?.id || playlist?.owner || '');
  const isOwner = Boolean(userId && userId === ownerId);
  const collaborator = playlist?.collaborators?.find(
    (entry) => String(entry.user?._id || entry.user?.id || entry.user) === userId
  );
  const canEditTracks = isOwner || collaborator?.role === 'editor';
  const isSaved = playlist?.savedBy?.some(
    (savedUser) => String(savedUser?._id || savedUser?.id || savedUser) === userId
  );

  const updatePlaylistCache = (updater) => {
    client.setQueryData(['playlist', playlistId], updater);
  };
  const updateMeta = useMutation({
    mutationFn: (values) => playlistApi.update(playlistId, values),
    onSuccess: (result) => {
      updatePlaylistCache(result?.playlist || result);
      client.invalidateQueries({ queryKey: ['playlists'] });
      setEditorOpen(false);
      toast.success('Playlist updated');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const removeTrack = useMutation({
    mutationFn: (itemId) => playlistApi.tracks(playlistId, { op: 'remove', tracks: [itemId] }),
    onMutate: async (itemId) => {
      await client.cancelQueries({ queryKey: ['playlist', playlistId] });
      const previous = client.getQueryData(['playlist', playlistId]);
      updatePlaylistCache((current) => ({
        ...current,
        tracks: current.tracks.filter((item) => String(item._id || item.id) !== String(itemId)),
      }));
      return { previous };
    },
    onSuccess: (result) => {
      if (result?.playlist) updatePlaylistCache(result.playlist);
      client.invalidateQueries({ queryKey: ['playlists'] });
      toast.success('Track removed');
    },
    onError: (error, _itemId, context) => {
      if (context?.previous) updatePlaylistCache(context.previous);
      toast.error(getErrorMessage(error));
    },
  });
  const reorder = useMutation({
    mutationFn: ({ from, to }) => playlistApi.tracks(playlistId, { op: 'reorder', from, to }),
    onMutate: async ({ from, to }) => {
      await client.cancelQueries({ queryKey: ['playlist', playlistId] });
      const previous = client.getQueryData(['playlist', playlistId]);
      updatePlaylistCache((current) => ({
        ...current,
        tracks: arrayMove(current.tracks, from, to),
      }));
      return { previous };
    },
    onSuccess: (result) => {
      if (result?.playlist) updatePlaylistCache(result.playlist);
    },
    onError: (error, _movement, context) => {
      if (context?.previous) updatePlaylistCache(context.previous);
      toast.error(getErrorMessage(error));
    },
  });
  const deletePlaylist = useMutation({
    mutationFn: () => playlistApi.remove(playlistId),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['playlists'] });
      toast.success('Playlist deleted');
      navigate('/library');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const savePlaylist = useMutation({
    mutationFn: () => playlistApi.save(playlistId),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['playlists'] });
      client.invalidateQueries({ queryKey: ['playlist', playlistId] });
      toast.success('Saved to your library');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const addCollaborator = useMutation({
    mutationFn: () =>
      playlistApi.addCollaborator(playlistId, {
        collaboratorId: collaboratorId.trim(),
        role: collaboratorRole,
      }),
    onSuccess: (result) => {
      const updated = result?.playlist || result;
      updatePlaylistCache(updated);
      setCollaboratorId('');
      toast.success('Collaborator added');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const trackIds = useMemo(() => tracks.map((item) => String(item._id || item.id)), [tracks]);

  if (query.isPending) return <Skeleton className="h-80" />;
  if (query.isError) return <ErrorState error={query.error} retry={query.refetch} />;
  if (!playlist) return <EmptyState title="Playlist not found" />;

  return (
    <div>
      <Link
        to="/library"
        className="mb-6 inline-flex items-center gap-2 text-sm text-white/45 hover:text-white"
      >
        <ArrowLeft size={16} /> Your library
      </Link>
      <section className="mb-8 flex flex-col gap-6 rounded-3xl border border-white/[.07] bg-panel p-5 sm:flex-row sm:items-end sm:p-7">
        {playlist.coverImage || playlist.coverUrl ? (
          <img
            src={playlist.coverImage || playlist.coverUrl}
            alt={`${playlist.name} cover`}
            className="aspect-square w-full max-w-52 rounded-2xl object-cover"
          />
        ) : (
          <div className="grid aspect-square w-full max-w-52 place-items-center rounded-2xl bg-gradient-to-br from-violet/40 to-pink/30">
            <ListMusic size={58} className="text-white/70" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-[.2em] text-white/40">
            {playlist.isPublic ? 'Public playlist' : 'Private playlist'}
          </p>
          <h1 className="mt-2 break-words font-display text-3xl font-extrabold sm:text-5xl">
            {playlist.name}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/50">
            {playlist.description || 'A collection made for listening together.'}
          </p>
          <p className="mt-3 text-xs text-white/35">
            {tracks.length} tracks
            {playlist.owner?.username ? ` · by ${playlist.owner.username}` : ''}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {canEditTracks && (
              <Button onClick={() => setSearchOpen(true)}>
                <Plus size={16} /> Add tracks
              </Button>
            )}
            {isOwner && (
              <>
                <Button variant="secondary" onClick={() => setEditorOpen(true)}>
                  <Pencil size={15} /> Edit details
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    if (window.confirm('Delete this playlist? This cannot be undone.')) {
                      deletePlaylist.mutate();
                    }
                  }}
                  loading={deletePlaylist.isPending}
                >
                  <Trash2 size={15} /> Delete
                </Button>
              </>
            )}
            {!isOwner && playlist.isPublic && !isSaved && (
              <Button
                variant="secondary"
                onClick={() => savePlaylist.mutate()}
                loading={savePlaylist.isPending}
              >
                <Save size={15} /> Save to library
              </Button>
            )}
          </div>
        </div>
      </section>
      {tracks.length === 0 ? (
        <EmptyState
          title="No tracks in this playlist"
          description={
            canEditTracks
              ? 'Search for a track and add it to this collection.'
              : 'The owner has not added any tracks yet.'
          }
          action={
            canEditTracks ? (
              <Button onClick={() => setSearchOpen(true)}>
                <Plus size={16} /> Add tracks
              </Button>
            ) : undefined
          }
        />
      ) : (
        <section className="overflow-hidden rounded-2xl border border-white/[.07] bg-panel">
          <div className="border-b border-white/[.06] px-4 py-3 text-xs font-bold uppercase tracking-wider text-white/35">
            Tracklist
          </div>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={({ active, over }) => {
              if (!canEditTracks || !over || active.id === over.id) return;
              const from = trackIds.indexOf(String(active.id));
              const to = trackIds.indexOf(String(over.id));
              if (from >= 0 && to >= 0) reorder.mutate({ from, to });
            }}
          >
            <SortableContext items={trackIds} strategy={verticalListSortingStrategy}>
              {tracks.map((item, index) => (
                <SortableTrack
                  key={trackIds[index]}
                  item={item}
                  index={index}
                  canEdit={canEditTracks}
                  onRemove={(id) => removeTrack.mutate(id)}
                />
              ))}
            </SortableContext>
          </DndContext>
        </section>
      )}
      {isOwner && (
        <section className="mt-6 rounded-2xl border border-white/[.07] bg-panel p-5">
          <div className="mb-4 flex items-center gap-2">
            <Users size={17} className="text-violet" />
            <h2 className="font-display font-bold">Collaborators</h2>
          </div>
          {playlist.collaborators?.length > 0 && (
            <ul className="mb-4 space-y-2 text-sm text-white/60">
              {playlist.collaborators.map((entry) => (
                <li
                  key={entry.user?._id || entry.user?.id || entry.user}
                  className="flex items-center justify-between rounded-lg bg-white/[.03] px-3 py-2"
                >
                  <span>{entry.user?.name || entry.user?.username || entry.user}</span>
                  <span className="text-xs capitalize text-white/35">{entry.role}</span>
                </li>
              ))}
            </ul>
          )}
          <form
            className="grid gap-3 sm:grid-cols-[1fr_150px_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              addCollaborator.mutate();
            }}
          >
            <Field
              label="Collaborator user ID"
              value={collaboratorId}
              onChange={(event) => setCollaboratorId(event.target.value)}
              placeholder="Paste a user ID"
              required
            />
            <Field
              as="select"
              label="Permission"
              value={collaboratorRole}
              onChange={(event) => setCollaboratorRole(event.target.value)}
            >
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </Field>
            <Button
              type="submit"
              loading={addCollaborator.isPending}
              className="self-end"
              disabled={!collaboratorId.trim()}
            >
              Add
            </Button>
          </form>
        </section>
      )}
      <PlaylistEditorModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        initialPlaylist={playlist}
        onSubmit={(values) => updateMeta.mutate(values)}
        isPending={updateMeta.isPending}
      />
      <TrackSearchDrawer
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        playlistId={playlistId}
      />
    </div>
  );
}
