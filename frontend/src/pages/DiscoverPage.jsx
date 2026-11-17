import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Headphones,
  LockKeyhole,
  Plus,
  Radio,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import PageHeader from '../components/layout/PageHeader';
import Button from '../components/ui/Button';
import Field from '../components/ui/Field';
import Modal from '../components/ui/Modal';
import EmptyState from '../components/ui/EmptyState';
import ErrorState from '../components/ui/ErrorState';
import { CardSkeleton } from '../components/ui/Skeleton';
import Avatar from '../components/ui/Avatar';
import { roomApi } from '../api/roomApi';
import { discoverApi } from '../api/discoverApi';
import { getErrorMessage } from '../api/client';
import { useRoomStore } from '../store/roomStore';
import { formatCount } from '../utils/formatters';

const roomSchema = z.object({
  title: z.string().min(3, 'Give your room a name').max(100),
  description: z.string().max(500).optional(),
  type: z.enum(['music', 'podcast']),
  genre: z.string().optional(),
  tags: z.string().optional(),
  maxParticipants: z.coerce.number().min(2).max(200),
  queueMode: z.enum(['open', 'vote', 'host-only']),
  isPublic: z.boolean(),
  chatEnabled: z.boolean(),
});

function RoomCard({ room, index }) {
  const host = room.host || {};
  const track = room.currentTrack || room.playbackState?.currentTrack;
  return (
    <motion.article
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.04 }}
      className="group overflow-hidden rounded-2xl border border-white/[.07] bg-panel transition hover:-translate-y-1 hover:border-accent/25 hover:shadow-glow"
    >
      <div className="relative aspect-[1.55] overflow-hidden bg-gradient-to-br from-[#332b5b] via-[#392b55] to-[#17171d]">
        {track?.artwork || track?.coverUrl ? (
          <img
            className="h-full w-full object-cover opacity-65 transition duration-500 group-hover:scale-105"
            src={track.artwork || track.coverUrl}
            alt=""
          />
        ) : (
          <div className="absolute -right-5 -top-8 h-44 w-44 rounded-full border-[28px] border-white/[.07]">
            <div className="absolute inset-5 rounded-full border border-white/10" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/10" />
        <div className="absolute left-4 top-4 flex items-center gap-2 rounded-full border border-white/15 bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-70" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
          </span>
          LIVE
        </div>
        {!room.isPublic && (
          <div className="absolute right-4 top-4 rounded-full bg-black/35 p-2 text-white">
            <LockKeyhole size={14} />
          </div>
        )}
        <div className="absolute bottom-4 left-4 right-4">
          <p className="text-xs font-medium text-white/60">
            {room.genres?.slice(0, 2).join(' · ') || room.type || 'Listening room'}
          </p>
          <h3 className="mt-1 truncate font-display text-xl font-bold">
            {room.title || room.name}
          </h3>
        </div>
      </div>
      <div className="flex items-center gap-3 p-4">
        <Avatar src={host.avatar} name={host.name || room.hostUsername} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">
            {host.name || room.hostUsername || 'Room host'}
          </p>
          <p className="text-xs text-white/40">hosting the room</p>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-white/50">
          <Users size={15} />{' '}
          {formatCount(
            room.liveParticipantCount || room.activeParticipantsCount || room.participantCount
          )}
        </div>
        <Button as={Link} to={`/room/${room._id || room.id}`} size="sm" className="ml-1">
          Join <ArrowRight size={14} />
        </Button>
      </div>
    </motion.article>
  );
}

export default function DiscoverPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const createOpen = searchParams.get('create') === '1';
  const search = searchParams.get('q') || '';
  const [code, setCode] = useState('');
  const [genre, setGenre] = useState('');
  const navigate = useNavigate();
  const client = useQueryClient();
  const setRoom = useRoomStore((state) => state.setRoom);
  const openCreate = () => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set('create', '1');
        return next;
      },
      { replace: true }
    );
  };
  const closeCreate = () => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('create');
        return next;
      },
      { replace: true }
    );
  };
  const updateSearch = (value) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set('q', value);
        else next.delete('q');
        return next;
      },
      { replace: true }
    );
  };
  const query = useQuery({
    queryKey: ['rooms', 'discover', search, genre],
    queryFn: () =>
      search
        ? discoverApi.search({ q: search, page: 1, limit: 18 })
        : discoverApi.rooms({ page: 1, limit: 18, genre: genre || undefined, sort: 'listeners' }),
    select: (result) => result?.rooms || [],
    staleTime: 30000,
  });
  const trending = useQuery({
    queryKey: ['rooms', 'trending'],
    queryFn: () => discoverApi.trending({ limit: 4 }),
    select: (result) => result?.rooms || [],
    staleTime: 60000,
  });
  const genres = useQuery({
    queryKey: ['genres'],
    queryFn: discoverApi.genres,
    select: (result) => result?.genres || [],
  });
  const createForm = useForm({
    resolver: zodResolver(roomSchema),
    defaultValues: {
      title: '',
      description: '',
      type: 'music',
      genre: '',
      tags: '',
      maxParticipants: 50,
      queueMode: 'open',
      isPublic: true,
      chatEnabled: true,
    },
  });
  const createRoom = useMutation({
    mutationFn: roomApi.create,
    onSuccess: (result) => {
      client.invalidateQueries({ queryKey: ['rooms'] });
      closeCreate();
      const room = result?.room || result;
      toast.success('Room created. Your stage is ready.');
      navigate(`/room/${room._id || room.id}`);
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const joinCode = useMutation({
    mutationFn: roomApi.joinByCode,
    onSuccess: (result) => {
      const room = result?.room || result;
      setRoom(room);
      navigate(`/room/${room._id || room.id}`);
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const trendingRooms = useMemo(() => trending.data || [], [trending.data]);
  const roomPreview = createForm.watch();

  return (
    <>
      <PageHeader
        eyebrow="The room is yours"
        title="Discover your next sound."
        description="Drop into a live room, meet your next favorite song, and make the moment yours."
        action={
          <Button onClick={openCreate}>
            <Plus size={17} /> Start a room
          </Button>
        }
      />
      <section className="relative mb-9 overflow-hidden rounded-[28px] border border-white/[.08] bg-[#1a1921] p-6 sm:p-9">
        <div className="absolute -right-16 -top-28 h-80 w-80 rounded-full bg-violet/15 blur-[70px]" />
        <div className="absolute bottom-[-100px] right-[22%] h-60 w-60 rounded-full bg-accent/[.08] blur-[80px]" />
        <div className="relative grid gap-8 lg:grid-cols-[1fr_auto] lg:items-end">
          <div className="max-w-2xl">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-accent/15 bg-accent/[.06] px-3 py-1.5 text-xs font-semibold text-accent">
              <Radio size={14} /> LIVE ROOMS, RIGHT NOW
            </div>
            <h2 className="font-display text-3xl font-extrabold leading-tight sm:text-5xl">
              Every song sounds
              <br className="hidden sm:block" /> better <span className="text-accent">shared.</span>
            </h2>
            <p className="mt-4 max-w-lg text-sm leading-relaxed text-white/50 sm:text-base">
              Find a room that feels like your kind of night—or create one and let your friends
              bring the soundtrack.
            </p>
            <div className="mt-7 flex flex-col gap-2 sm:flex-row">
              <label className="flex h-12 max-w-md flex-1 items-center gap-3 rounded-xl border border-white/10 bg-black/20 px-4 focus-within:border-accent/50">
                <Search size={18} className="shrink-0 text-white/40" />
                <input
                  aria-label="Search rooms"
                  value={search}
                  onChange={(event) => updateSearch(event.target.value)}
                  placeholder="Search rooms, genres, hosts..."
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/35"
                />
                {search && (
                  <button onClick={() => updateSearch('')} aria-label="Clear search">
                    <X size={15} className="text-white/50" />
                  </button>
                )}
              </label>
              <div className="flex h-12 items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 sm:w-52">
                <LockKeyhole size={16} className="text-white/40" />
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value.toUpperCase())}
                  onKeyDown={(event) =>
                    event.key === 'Enter' && code.trim() && joinCode.mutate(code.trim())
                  }
                  placeholder="Have an invite code?"
                  aria-label="Invite code"
                  className="min-w-0 flex-1 bg-transparent text-sm uppercase tracking-wider outline-none placeholder:normal-case placeholder:tracking-normal placeholder:text-white/35"
                />
                <button
                  disabled={!code.trim() || joinCode.isPending}
                  onClick={() => joinCode.mutate(code.trim())}
                  className="text-accent disabled:opacity-30"
                  aria-label="Join with code"
                >
                  <ArrowRight size={17} />
                </button>
              </div>
            </div>
          </div>
          <div className="hidden h-40 w-40 items-center justify-center rounded-full border border-white/10 bg-black/10 lg:flex">
            <div className="grid h-28 w-28 place-items-center rounded-full border border-white/10 bg-gradient-to-br from-accent/20 to-violet/20 text-accent shadow-glow">
              <Headphones size={46} />
            </div>
          </div>
        </div>
      </section>
      {(genres.data || []).length > 0 && (
        <div className="mb-8 flex gap-2 overflow-x-auto pb-2">
          {genres.data
            .slice(0, 10)
            .map((item) => (typeof item === 'string' ? item : item.genre || item.tag))
            .filter(Boolean)
            .map((item) => (
              <button
                key={item}
                onClick={() => setGenre(genre === item ? '' : item)}
                className={`shrink-0 rounded-full border px-4 py-2 text-xs font-semibold transition ${genre === item ? 'border-accent/50 bg-accent/10 text-accent' : 'border-white/[.08] text-white/50 hover:border-white/20 hover:text-white'}`}
              >
                {item || 'All rooms'}
              </button>
            ))}
        </div>
      )}
      {trendingRooms.length > 0 && !search && !genre && (
        <section className="mb-10">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles size={17} className="text-violet" />
              <h2 className="font-display text-xl font-bold">Rooms with a moment</h2>
            </div>
            <span className="text-xs text-white/35">Trending now</span>
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {trendingRooms.map((room, index) => (
              <RoomCard key={room._id} room={room} index={index} />
            ))}
          </div>
        </section>
      )}
      <section>
        <div className="mb-4 flex items-end justify-between">
          <div>
            <p className="mb-1 text-xs font-bold uppercase tracking-[.2em] text-accent">
              {search ? 'Search results' : genre || 'Open doors'}
            </p>
            <h2 className="font-display text-xl font-bold">
              {search ? `Rooms matching “${search}”` : 'Live rooms to join'}
            </h2>
          </div>
          {query.data && <span className="text-xs text-white/35">{query.data.length} rooms</span>}
        </div>
        {query.isPending ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <CardSkeleton key={n} />
            ))}
          </div>
        ) : query.isError ? (
          <ErrorState error={query.error} retry={query.refetch} />
        ) : query.data.length === 0 ? (
          <EmptyState
            title="No rooms found just yet"
            description="Try another search or start a room and set the vibe."
            action={
              <Button onClick={openCreate}>
                <Plus size={16} /> Create a room
              </Button>
            }
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {query.data.map((room, index) => (
              <RoomCard key={room._id || room.code} room={room} index={index} />
            ))}
          </div>
        )}
      </section>
      <Modal open={createOpen} onClose={closeCreate} title="Set the scene" className="max-w-4xl">
        <form
          className="grid gap-6 md:grid-cols-[1fr_.8fr]"
          onSubmit={createForm.handleSubmit((values) =>
            createRoom.mutate({
              ...values,
              genres: values.genre ? [values.genre] : [],
              tags: values.tags
                ? values.tags
                    .split(',')
                    .map((tag) => tag.trim())
                    .filter(Boolean)
                : values.genre
                  ? [values.genre]
                  : [],
            })
          )}
        >
          <div className="space-y-4">
            <Field
              label="Room name"
              placeholder="Sunday morning, soft focus..."
              error={createForm.formState.errors.title?.message}
              {...createForm.register('title')}
            />
            <Field
              as="textarea"
              label="A little context"
              rows={3}
              placeholder="What are we listening to?"
              className="py-3"
              error={createForm.formState.errors.description?.message}
              {...createForm.register('description')}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field as="select" label="Room type" {...createForm.register('type')}>
                <option value="music">Music</option>
                <option value="podcast">Podcast</option>
              </Field>
              <Field
                as="input"
                label="Genre"
                placeholder="Indie, soul, jazz..."
                {...createForm.register('genre')}
              />
            </div>
            <Field
              label="Tags"
              placeholder="late-night, mellow, focus"
              hint="Separate tags with commas."
              {...createForm.register('tags')}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field as="select" label="Queue style" {...createForm.register('queueMode')}>
                <option value="open">Open to everyone</option>
                <option value="vote">Vote to decide</option>
                <option value="host-only">Host curates</option>
              </Field>
              <Field
                type="number"
                label="Room capacity (2–200)"
                {...createForm.register('maxParticipants')}
              />
            </div>
            <label className="flex items-center gap-3 rounded-xl border border-white/[.08] p-3 text-sm text-white/70">
              <input
                type="checkbox"
                className="h-4 w-4 accent-lime-300"
                {...createForm.register('isPublic')}
              />
              Make this room discoverable
            </label>
            <label className="flex items-center gap-3 rounded-xl border border-white/[.08] p-3 text-sm text-white/70">
              <input
                type="checkbox"
                className="h-4 w-4 accent-lime-300"
                {...createForm.register('chatEnabled')}
              />
              Enable room chat
            </label>
            <Button loading={createRoom.isPending} className="w-full">
              Create listening room <ArrowRight size={16} />
            </Button>
          </div>
          <div className="self-start rounded-2xl border border-white/[.08] bg-gradient-to-br from-[#28243c] to-[#19191f] p-5">
            <p className="text-xs font-bold uppercase tracking-[.18em] text-accent">Live preview</p>
            <div className="mt-4 flex aspect-[1.5] items-end rounded-xl bg-gradient-to-br from-violet/40 to-pink/20 p-4">
              <div>
                <p className="text-xs text-white/60">
                  {roomPreview.genre || roomPreview.type || 'Listening room'}
                </p>
                <h3 className="mt-1 break-words font-display text-xl font-bold">
                  {roomPreview.title || 'Your room name'}
                </h3>
              </div>
            </div>
            <p className="mt-4 min-h-10 text-sm text-white/55">
              {roomPreview.description || 'Add a little context for everyone joining.'}
            </p>
            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-white/[.08] px-3 py-1.5">
                {roomPreview.isPublic ? 'Public' : 'Private'}
              </span>
              <span className="rounded-full bg-white/[.08] px-3 py-1.5">
                {roomPreview.queueMode === 'host-only'
                  ? 'Host curated'
                  : roomPreview.queueMode === 'vote'
                    ? 'Vote queue'
                    : 'Open queue'}
              </span>
              <span className="rounded-full bg-white/[.08] px-3 py-1.5">
                {roomPreview.chatEnabled ? 'Chat on' : 'Chat off'}
              </span>
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}
