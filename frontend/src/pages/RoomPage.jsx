import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Clipboard,
  Headphones,
  Heart,
  ListMusic,
  LogOut,
  Pause,
  Play,
  Plus,
  Radio,
  Settings,
  Save,
  Share2,
  SkipForward,
  Sparkles,
  Users,
  Volume2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { roomApi } from '../api/roomApi';
import { queueApi } from '../api/queueApi';
import { playlistApi } from '../api/playlistApi';
import { getErrorMessage } from '../api/client';
import { useRoomStore } from '../store/roomStore';
import { useAuthStore } from '../store/authStore';
import { estimatePositionMs } from '../utils/clockSync';
import { formatCount, formatTime } from '../utils/formatters';
import { useAudioPlayer } from '../hooks/useAudioPlayer';
import Avatar from '../components/ui/Avatar';
import Button from '../components/ui/Button';
import Field from '../components/ui/Field';
import EmptyState from '../components/ui/EmptyState';
import ErrorState from '../components/ui/ErrorState';
import Skeleton from '../components/ui/Skeleton';
import Modal from '../components/ui/Modal';
import QueuePanel from '../components/room/QueuePanel';
import ChatPanel from '../components/room/ChatPanel';
import TrackSearchDrawer from '../components/music/TrackSearchDrawer';
import { socketEvents } from '../sockets/events';
import { getSocket } from '../sockets/socket';

const mergeQueueVotes = (incoming, current) => {
  const existingById = new Map(current.map((item) => [String(item._id || item.id), item]));
  return incoming.map((item) => {
    const existing = existingById.get(String(item._id || item.id));
    return {
      ...existing,
      ...item,
      userVote: Object.hasOwn(item, 'userVote') ? item.userVote : (existing?.userVote ?? null),
    };
  });
};

export default function RoomPage() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const roomState = useRoomStore((state) => state.state);
  const syncedRoom = useRoomStore((state) => state.room);
  const roomClosed = useRoomStore((state) => state.roomClosed);
  const setRoom = useRoomStore((state) => state.setRoom);
  const setRoomClosed = useRoomStore((state) => state.setRoomClosed);
  const connected = useRoomStore((state) => state.connected);
  const connectionStatus = useRoomStore((state) => state.connectionStatus);
  const participants = useRoomStore((state) => state.participants);
  const [addTrackOpen, setAddTrackOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [activePanel, setActivePanel] = useState('queue');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [seekValue, setSeekValue] = useState(null);
  const [importPlaylistOpen, setImportPlaylistOpen] = useState(false);
  const [importPlaylistId, setImportPlaylistId] = useState('');
  const [saveHistoryOpen, setSaveHistoryOpen] = useState(false);
  const [historyPlaylist, setHistoryPlaylist] = useState({
    name: '',
    description: '',
    isPublic: false,
  });
  const roomQuery = useQuery({
    queryKey: ['room', roomId],
    queryFn: () => roomApi.detail(roomId),
    select: (result) => result?.room || result,
  });
  useEffect(() => {
    if (roomQuery.data) setRoom(roomQuery.data);
  }, [roomQuery.data, setRoom]);

  const currentRoomState = String(roomState?.roomId || '') === String(roomId) ? roomState : null;
  const syncedRoomMatchesRoute = String(syncedRoom?._id || syncedRoom?.id || '') === String(roomId);
  const roomMembershipRole = syncedRoomMatchesRoute
    ? syncedRoom?.userRoomRole
    : roomQuery.data?.userRoomRole;
  const hasRoomMembership = ['host', 'co-host', 'listener'].includes(roomMembershipRole);
  const queueQuery = useQuery({
    queryKey: ['queue', roomId],
    queryFn: () => queueApi.list(roomId),
    select: (result) => result?.queue || [],
    enabled: Boolean(roomQuery.data && hasRoomMembership),
  });
  const playlistChoices = useQuery({
    queryKey: ['playlists', 'room-import'],
    queryFn: () => playlistApi.list({ page: 1, limit: 100, filter: 'library' }),
    enabled: importPlaylistOpen,
    select: (result) => result?.playlists || [],
  });
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return undefined;
    const updateQueue = (updater) => {
      client.setQueryData(['queue', roomId], (current) => ({
        ...(current || {}),
        queue: updater(Array.isArray(current?.queue) ? current.queue : []),
      }));
    };
    const onQueueUpdated = ({ queue: nextQueue }) => {
      if (!Array.isArray(nextQueue)) return;
      updateQueue((current) => mergeQueueVotes(nextQueue, current));
    };
    const onQueueAdded = (payload) => {
      const item = payload?.item;
      if (!item?._id) return;
      updateQueue((current) =>
        current.some((existing) => String(existing._id) === String(item._id))
          ? current
          : [
              ...current,
              {
                ...item,
                track: item.track || payload.track,
                addedBy: item.addedBy || payload.addedBy,
              },
            ]
      );
    };
    const onQueueRemoved = ({ itemId }) => {
      if (!itemId) return;
      updateQueue((current) =>
        current.filter((item) => String(item._id || item.id) !== String(itemId))
      );
    };
    const onQueueVoteUpdated = (event) => {
      if (!event?.itemId) return;
      updateQueue((current) =>
        current.map((item) =>
          String(item._id || item.id) === String(event.itemId)
            ? {
                ...item,
                score: event.score ?? item.score,
                upvotes: event.upvotes ?? item.upvotes,
                downvotes: event.downvotes ?? item.downvotes,
                voteCount: event.voteCount ?? item.voteCount,
                userVote:
                  String(event.userId) === String(user?._id)
                    ? (event.userVote ?? null)
                    : item.userVote,
              }
            : item
        )
      );
    };
    const onQueueReordered = ({ queue: nextQueue }) => {
      if (!Array.isArray(nextQueue)) return;
      updateQueue((current) => mergeQueueVotes(nextQueue, current));
    };
    socket.on(socketEvents.queueUpdated, onQueueUpdated);
    socket.on(socketEvents.queueAdded, onQueueAdded);
    socket.on(socketEvents.queueRemoved, onQueueRemoved);
    socket.on(socketEvents.voteUpdated, onQueueVoteUpdated);
    socket.on(socketEvents.queueReordered, onQueueReordered);
    return () => {
      socket.off(socketEvents.queueUpdated, onQueueUpdated);
      socket.off(socketEvents.queueAdded, onQueueAdded);
      socket.off(socketEvents.queueRemoved, onQueueRemoved);
      socket.off(socketEvents.voteUpdated, onQueueVoteUpdated);
      socket.off(socketEvents.queueReordered, onQueueReordered);
    };
  }, [client, roomId, user?._id]);

  const role =
    currentRoomState?.room?.userRoomRole ||
    currentRoomState?.userRoomRole ||
    (syncedRoomMatchesRoute ? syncedRoom?.userRoomRole : undefined) ||
    roomQuery.data?.userRoomRole ||
    'listener';
  const canControl = role === 'host' || role === 'co-host';
  const playback =
    currentRoomState?.playbackState || currentRoomState || roomQuery.data?.playbackState || {};
  const currentTrack =
    currentRoomState?.currentTrack ||
    playback.currentTrack ||
    roomQuery.data?.playbackState?.currentTrack;
  const duration = Number(currentTrack?.durationMs || 0);
  const position = estimatePositionMs(playback, now, duration);
  const progress = duration ? Math.min(100, (position / duration) * 100) : 0;
  const queue = queueQuery.data || currentRoomState?.queue || [];
  const room = roomQuery.data;
  const audio = useAudioPlayer({
    source: currentTrack?.previewUrl || currentTrack?.streamUrl,
    isPlaying: Boolean(playback.isPlaying),
    positionMs: position,
  });
  const liveParticipants = participants.length ? participants : room?.participants || [];

  const playbackMutation = useMutation({
    mutationFn: ({ action, positionMs }) =>
      roomApi.playback(roomId, { action, ...(positionMs === undefined ? {} : { positionMs }) }),
    onSuccess: async () => {
      client.invalidateQueries({ queryKey: ['room', roomId] });
      try {
        const snapshot = await roomApi.state(roomId);
        useRoomStore.getState().setState({ ...snapshot, roomId });
      } catch (error) {
        toast.error(getErrorMessage(error));
      }
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const addMutation = useMutation({
    mutationFn: (track) =>
      queueApi.add(roomId, {
        provider: track.provider || 'itunes',
        externalId: track.externalId || track.id,
        title: track.title,
        artist: track.artist,
        durationMs: track.durationMs || track.duration || 180000,
        artwork: track.artwork || track.coverUrl || '',
        album: track.album || '',
        previewUrl: track.previewUrl || '',
      }),
    onSuccess: (result) => {
      if (Array.isArray(result?.queue)) {
        client.setQueryData(['queue', roomId], (current) => ({
          ...(current || {}),
          queue: mergeQueueVotes(result.queue, Array.isArray(current?.queue) ? current.queue : []),
        }));
      }
      setAddTrackOpen(false);
      toast.success('Added to the room queue');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const importPlaylistMutation = useMutation({
    mutationFn: () => playlistApi.importToRoomQueue(roomId, importPlaylistId),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['queue', roomId] });
      setImportPlaylistOpen(false);
      setImportPlaylistId('');
      toast.success('Playlist imported into the queue');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const saveHistoryMutation = useMutation({
    mutationFn: () => playlistApi.saveRoomHistory(roomId, historyPlaylist),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['playlists'] });
      setSaveHistoryOpen(false);
      setHistoryPlaylist({ name: '', description: '', isPublic: false });
      toast.success('Played history saved as a playlist');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const voteMutation = useMutation({
    mutationFn: ({ itemId, value, currentVote }) =>
      currentVote === value
        ? queueApi.removeVote(roomId, itemId)
        : queueApi.vote(roomId, itemId, value),
    onMutate: async ({ itemId, value, currentVote }) => {
      await client.cancelQueries({ queryKey: ['queue', roomId] });
      const previous = client.getQueryData(['queue', roomId]);
      const nextVote = currentVote === value ? null : value;
      client.setQueryData(['queue', roomId], (current) => {
        const currentItems = Array.isArray(current?.queue) ? current.queue : [];
        const updated = currentItems.map((item) => {
          if (String(item._id || item.id) !== String(itemId)) return item;
          const oldVote = Number(item.userVote || 0);
          const upvotes = Math.max(
            0,
            Number(item.upvotes || 0) - (oldVote === 1 ? 1 : 0) + (nextVote === 1 ? 1 : 0)
          );
          const downvotes = Math.max(
            0,
            Number(item.downvotes || 0) - (oldVote === -1 ? 1 : 0) + (nextVote === -1 ? 1 : 0)
          );
          return {
            ...item,
            userVote: nextVote,
            upvotes,
            downvotes,
            score: upvotes - downvotes,
            voteCount: Math.max(
              0,
              Number(item.voteCount || 0) - (oldVote ? 1 : 0) + (nextVote ? 1 : 0)
            ),
          };
        });
        return {
          ...(current || {}),
          queue: updated.sort((a, b) => Number(b.score || 0) - Number(a.score || 0)),
        };
      });
      return { previous };
    },
    onSuccess: (result, variables) => {
      if (!Array.isArray(result?.queue)) return;
      client.setQueryData(['queue', roomId], (current) => {
        const prior = Array.isArray(current?.queue) ? current.queue : [];
        return {
          ...(current || {}),
          queue: mergeQueueVotes(result.queue, prior).map((item) => ({
            ...item,
            userVote:
              String(item._id || item.id) === String(variables.itemId)
                ? (result.userVote ?? null)
                : item.userVote,
          })),
        };
      });
    },
    onError: (error, _variables, context) => {
      if (context?.previous) client.setQueryData(['queue', roomId], context.previous);
      toast.error(getErrorMessage(error));
    },
  });
  const removeQueueMutation = useMutation({
    mutationFn: (itemId) => queueApi.remove(roomId, itemId),
    onMutate: async (itemId) => {
      await client.cancelQueries({ queryKey: ['queue', roomId] });
      const previous = client.getQueryData(['queue', roomId]);
      client.setQueryData(['queue', roomId], (current) => ({
        ...(current || {}),
        queue: (Array.isArray(current?.queue) ? current.queue : []).filter(
          (item) => String(item._id || item.id) !== String(itemId)
        ),
      }));
      return { previous };
    },
    onSuccess: (result) => {
      if (Array.isArray(result?.queue)) {
        client.setQueryData(['queue', roomId], (current) => {
          const prior = Array.isArray(current?.queue) ? current.queue : [];
          return {
            ...(current || {}),
            queue: mergeQueueVotes(result.queue, prior),
          };
        });
      }
      toast.success('Track removed from the queue.');
    },
    onError: (error, _itemId, context) => {
      if (context?.previous) client.setQueryData(['queue', roomId], context.previous);
      toast.error(getErrorMessage(error));
    },
  });
  const reorderMutation = useMutation({
    mutationFn: ({ itemId, newPosition }) => queueApi.reorder(roomId, { itemId, newPosition }),
    onMutate: async ({ itemId, newPosition }) => {
      await client.cancelQueries({ queryKey: ['queue', roomId] });
      const previous = client.getQueryData(['queue', roomId]);
      client.setQueryData(['queue', roomId], (current) => {
        const items = [...(Array.isArray(current?.queue) ? current.queue : [])];
        const from = items.findIndex((item) => String(item._id || item.id) === String(itemId));
        if (from < 0) return current;
        const [moved] = items.splice(from, 1);
        items.splice(Math.max(0, Math.min(newPosition, items.length)), 0, moved);
        return { ...(current || {}), queue: items };
      });
      return { previous };
    },
    onSuccess: (result) => {
      if (Array.isArray(result?.queue)) {
        client.setQueryData(['queue', roomId], (current) => {
          const prior = Array.isArray(current?.queue) ? current.queue : [];
          return {
            ...(current || {}),
            queue: mergeQueueVotes(result.queue, prior),
          };
        });
      }
    },
    onError: (error, _variables, context) => {
      if (context?.previous) client.setQueryData(['queue', roomId], context.previous);
      toast.error(getErrorMessage(error));
    },
  });
  const leaveMutation = useMutation({
    mutationFn: () => roomApi.leave(roomId),
    onSuccess: () => {
      useRoomStore.getState().clearRoom();
      toast.success('You left the listening room.');
      navigate('/discover');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const updateRoomMutation = useMutation({
    mutationFn: (values) => roomApi.update(roomId, values),
    onSuccess: (result) => {
      const updatedRoom = result?.room || result;
      setRoom(updatedRoom);
      client.setQueryData(['room', roomId], { room: updatedRoom });
      setSettingsOpen(false);
      toast.success('Room settings updated.');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const closeRoomMutation = useMutation({
    mutationFn: () => roomApi.close(roomId),
    onSuccess: () => setRoomClosed(true),
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const emitPlayback = (action, positionMs) => {
    if (!canControl) return;
    const socket = getSocket();
    const payload = { roomId, action, ...(positionMs === undefined ? {} : { positionMs }) };
    if (socket?.connected) {
      socket.emit(socketEvents.playbackControl, payload, (response) => {
        if (response?.success === false)
          toast.error(response.message || 'Playback control failed.');
      });
    } else playbackMutation.mutate({ action, positionMs });
  };
  const openSettings = () => {
    setSettingsDraft({
      title: room.title || room.name || '',
      description: room.description || '',
      isPublic: room.isPublic ?? !room.isPrivate,
      chatEnabled: room.chatEnabled ?? room.settings?.chatEnabled ?? true,
      queueMode: room.queueMode || room.settings?.queueMode || 'open',
      maxParticipants: room.maxParticipants || room.settings?.maxParticipants || 50,
    });
    setSettingsOpen(true);
  };
  const copyInvite = async () => {
    const invite = room.inviteCode || room.code;
    try {
      await navigator.clipboard.writeText(invite);
      toast.success('Invite code copied.');
    } catch {
      toast.error('Could not copy the invite code.');
    }
  };
  const shareRoom = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: room.title || room.name, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success('Room link copied.');
      }
    } catch (error) {
      if (error.name !== 'AbortError') toast.error('Could not share this room.');
    }
  };

  if (roomQuery.isPending)
    return (
      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <Skeleton className="h-[520px]" />
        <Skeleton className="h-[520px]" />
      </div>
    );
  if (roomQuery.isError) return <ErrorState error={roomQuery.error} retry={roomQuery.refetch} />;
  if (!room)
    return (
      <EmptyState
        title="This room is unavailable"
        action={
          <Button as={Link} to="/discover">
            Back to discover
          </Button>
        }
      />
    );

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <Link
          to="/discover"
          className="inline-flex items-center gap-2 text-sm text-white/45 transition hover:text-white"
        >
          <ArrowLeft size={16} /> Discover
        </Link>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="flex items-center gap-2 rounded-full border border-white/[.08] bg-white/[.03] px-3 py-1.5 text-xs">
            <span className={`h-2 w-2 rounded-full ${connected ? 'bg-accent' : 'bg-rose-400'}`} />
            <span className="text-white/60">
              {connected ? 'Live sync connected' : 'Reconnecting'}
            </span>
            <span className="mx-1 h-3 w-px bg-white/10" />
            <Users size={13} className="text-white/45" />
            <span className="font-semibold">
              {formatCount(
                room.liveParticipantCount || room.activeParticipantsCount || liveParticipants.length
              )}
            </span>
          </div>
          {(room.inviteCode || room.code) && (
            <Button variant="secondary" size="sm" onClick={copyInvite}>
              <Clipboard size={14} /> Invite code
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={shareRoom} aria-label="Share room">
            <Share2 size={14} />
          </Button>
          {role === 'host' && (
            <Button variant="secondary" size="sm" onClick={openSettings}>
              <Settings size={14} /> Settings
            </Button>
          )}
          <Button
            variant="danger"
            size="sm"
            loading={leaveMutation.isPending}
            onClick={() => leaveMutation.mutate()}
          >
            <LogOut size={14} /> Leave
          </Button>
        </div>
      </div>
      {connectionStatus !== 'connected' && (
        <div
          role="status"
          className="mb-5 rounded-xl border border-amber-300/15 bg-amber-300/[.06] px-4 py-3 text-sm text-amber-100/80"
        >
          {connectionStatus === 'error'
            ? 'Live sync is unavailable. Reconnecting; playback state will refresh when the connection returns.'
            : 'Reconnecting to the listening room…'}
        </div>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,.8fr)]">
        <div className="space-y-5">
          <section className="relative overflow-hidden rounded-[28px] border border-white/[.08] bg-panel p-5 sm:p-8">
            {currentTrack?.coverUrl && (
              <div
                className="absolute inset-0 bg-cover bg-center opacity-[.14] blur-3xl"
                style={{ backgroundImage: `url(${currentTrack.coverUrl})` }}
              />
            )}
            <audio ref={audio.audioRef} preload="none" aria-hidden="true" />
            <div className="relative">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[.22em] text-accent">
                    You’re in the room
                  </p>
                  <h1 className="mt-1 font-display text-2xl font-extrabold sm:text-3xl">
                    {room.title || room.name}
                  </h1>
                </div>
                <div className="flex items-center gap-2 rounded-full bg-rose-400/10 px-3 py-1.5 text-xs font-bold text-rose-200">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-rose-300" /> LIVE
                </div>
              </div>
              <div className="grid gap-7 sm:grid-cols-[minmax(180px,260px)_1fr] sm:items-center">
                <motion.div
                  initial={{ scale: 0.97, opacity: 0.8 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="relative mx-auto aspect-square w-full max-w-[280px] overflow-hidden rounded-3xl bg-gradient-to-br from-[#615392] via-[#312a4d] to-[#17171d] shadow-2xl shadow-black/30"
                >
                  {currentTrack?.coverUrl || currentTrack?.artwork ? (
                    <img
                      src={currentTrack.coverUrl || currentTrack.artwork}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="absolute inset-0 grid place-items-center">
                      <div className="grid h-40 w-40 place-items-center rounded-full border border-white/10 bg-white/[.04] text-accent">
                        <Headphones size={64} />
                      </div>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/45 to-transparent" />
                  <div className="absolute bottom-4 left-4 flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5, 6, 7].map((bar) => (
                      <span
                        key={bar}
                        style={{
                          height: `${9 + ((bar * 13) % 24)}px`,
                          animationDelay: `${bar * 70}ms`,
                        }}
                        className={`w-1 rounded-full bg-accent/90 ${playback.isPlaying ? 'animate-equalizer' : ''}`}
                      />
                    ))}
                  </div>
                </motion.div>
                <div className="min-w-0">
                  <div className="mb-4 inline-flex items-center gap-2 text-xs font-semibold text-white/45">
                    <Sparkles size={14} className="text-violet" /> NOW PLAYING
                  </div>
                  {currentTrack ? (
                    <>
                      <h2 className="truncate font-display text-3xl font-extrabold leading-tight sm:text-4xl">
                        {currentTrack.title}
                      </h2>
                      <p className="mt-2 truncate text-lg text-white/55">{currentTrack.artist}</p>
                      <p className="mt-1 text-sm text-white/35">
                        {currentTrack.album || 'Shared listening'}
                      </p>
                    </>
                  ) : (
                    <>
                      <h2 className="font-display text-2xl font-bold">Pick the first song.</h2>
                      <p className="mt-2 text-sm text-white/45">
                        Search a track below and add it to the queue.
                      </p>
                    </>
                  )}
                  <div className="mt-7">
                    <div className="mb-2 flex justify-between text-xs tabular-nums text-white/40">
                      <span>{formatTime(position)}</span>
                      <span>{formatTime(duration)}</span>
                    </div>
                    {canControl && duration > 0 ? (
                      <input
                        aria-label="Seek playback position"
                        type="range"
                        min="0"
                        max={duration}
                        step="1000"
                        value={seekValue ?? position}
                        onChange={(event) => setSeekValue(Number(event.target.value))}
                        onPointerUp={(event) => {
                          emitPlayback('seek', Number(event.currentTarget.value));
                          setSeekValue(null);
                        }}
                        onKeyUp={(event) => {
                          if (event.key.startsWith('Arrow')) {
                            emitPlayback('seek', Number(event.currentTarget.value));
                            setSeekValue(null);
                          }
                        }}
                        className="h-1.5 w-full cursor-pointer accent-lime-300"
                      />
                    ) : (
                      <div
                        role="progressbar"
                        aria-label="Playback progress"
                        aria-valuemin={0}
                        aria-valuemax={duration}
                        aria-valuenow={position}
                        className="h-1.5 overflow-hidden rounded-full bg-white/10"
                      >
                        <div
                          className="h-full rounded-full bg-accent transition-[width] duration-1000"
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                    )}
                  </div>
                  <div className="mt-5 flex items-center gap-3">
                    <Button variant="ghost" className="h-11 w-11 rounded-full p-0 text-white/60">
                      <Heart size={18} />
                    </Button>
                    <Button
                      disabled={!canControl || !currentTrack}
                      aria-label={playback.isPlaying ? 'Pause playback' : 'Start playback'}
                      onClick={() => emitPlayback(playback.isPlaying ? 'pause' : 'play')}
                      className="h-14 w-14 rounded-full p-0"
                    >
                      <span>
                        {playback.isPlaying ? (
                          <Pause size={22} fill="currentColor" />
                        ) : (
                          <Play size={22} fill="currentColor" className="ml-1" />
                        )}
                      </span>
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={!canControl}
                      aria-label="Skip track"
                      onClick={() => emitPlayback('next')}
                      className="h-11 w-11 rounded-full p-0 text-white/70"
                    >
                      <SkipForward size={20} />
                    </Button>
                    {!canControl && (
                      <span className="text-xs text-white/30">Host controls playback</span>
                    )}
                  </div>
                  {audio.autoplayBlocked && (
                    <Button className="mt-4" onClick={audio.resume}>
                      <Play size={15} /> Tap to join the music
                    </Button>
                  )}
                  {audio.sourceUnavailable && (
                    <p className="mt-3 text-xs text-white/40">
                      This track has no playable preview at the current position.
                    </p>
                  )}
                  {!currentTrack?.previewUrl && !currentTrack?.streamUrl && playback.isPlaying && (
                    <p className="mt-3 text-xs text-white/40">
                      Playback is synchronized; this track does not provide a browser preview.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>
          {!hasRoomMembership ? (
            <section className="rounded-2xl border border-white/[.07] bg-panel p-5">
              <p role="status" className="py-8 text-center text-sm text-white/45">
                {connectionStatus === 'error'
                  ? 'Join failed. Check the invite code or room capacity, then try again.'
                  : 'Joining the room…'}
              </p>
            </section>
          ) : (
            <QueuePanel
              items={queue}
              history={room.history || []}
              isLoading={queueQuery.isPending}
              error={queueQuery.error}
              onRetry={queueQuery.refetch}
              isHost={canControl}
              canReorder={canControl}
              currentUserId={user?._id || user?.id}
              currentTrackId={currentTrack?._id || currentTrack?.id}
              onVote={(item, value) =>
                voteMutation.mutate({
                  itemId: item._id || item.id,
                  value,
                  currentVote: Number(item.userVote || 0),
                })
              }
              onRemove={(item) => removeQueueMutation.mutate(item._id || item.id)}
              isVoting={voteMutation.isPending}
              onReorder={(itemId, newPosition, oldPosition) =>
                reorderMutation.mutate({ itemId, newPosition, oldPosition })
              }
              onAdd={() => {
                setAddTrackOpen(true);
              }}
              canAdd={
                canControl || (room.queueMode || room.settings?.queueMode || 'open') !== 'host-only'
              }
              reorderPending={reorderMutation.isPending}
            />
          )}
        </div>
        <aside className="space-y-5">
          <div
            role="tablist"
            aria-label="Room panels"
            className="grid grid-cols-3 rounded-xl border border-white/[.07] bg-panel p-1"
          >
            {[
              ['queue', 'Queue'],
              ['chat', 'Chat'],
              ['listeners', 'Listeners'],
            ].map(([panel, label]) => (
              <button
                key={panel}
                type="button"
                role="tab"
                aria-selected={activePanel === panel}
                onClick={() => setActivePanel(panel)}
                className={`rounded-lg px-2 py-2 text-sm font-semibold transition ${
                  activePanel === panel
                    ? 'bg-white/[.1] text-white'
                    : 'text-white/40 hover:text-white/70'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {activePanel === 'queue' && (
            <section className="min-h-[340px] rounded-2xl border border-white/[.07] bg-panel p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold">Up next</h2>
                  <p className="mt-1 text-xs text-white/35">{queue.length} tracks in the queue</p>
                </div>
                <div className="flex flex-wrap justify-end gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={
                      !canControl &&
                      (room.queueMode || room.settings?.queueMode || 'open') === 'host-only'
                    }
                    onClick={() => setImportPlaylistOpen(true)}
                  >
                    <ListMusic size={14} /> Import playlist
                  </Button>
                  {role === 'host' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setHistoryPlaylist({
                          name: `${room.title || 'Listening session'} — played`,
                          description: `Tracks played in ${room.title || 'this listening session'}.`,
                          isPublic: false,
                        });
                        setSaveHistoryOpen(true);
                      }}
                    >
                      <Save size={14} /> Save history
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={
                      !canControl &&
                      (room.queueMode || room.settings?.queueMode || 'open') === 'host-only'
                    }
                    onClick={() => setAddTrackOpen(true)}
                  >
                    <Plus size={14} /> Add
                  </Button>
                </div>
              </div>
              {queue.length ? (
                <div className="space-y-2">
                  {queue.slice(0, 8).map((item, index) => {
                    const track = item.track || item;
                    return (
                      <div key={item._id || track._id} className="flex min-w-0 items-center gap-3">
                        <span className="w-4 text-xs text-white/30">{index + 1}</span>
                        <img
                          src={track.coverUrl || track.artwork}
                          alt=""
                          className="h-9 w-9 rounded-md bg-white/5 object-cover"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{track.title}</p>
                          <p className="truncate text-xs text-white/40">{track.artist}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="py-10 text-center text-sm text-white/40">The queue is open.</p>
              )}
            </section>
          )}
          {activePanel === 'chat' && (
            <ChatPanel
              roomId={roomId}
              user={user}
              role={role}
              hostId={room.host?._id || room.host}
              participants={liveParticipants}
              enabled={room.chatEnabled ?? room.settings?.chatEnabled ?? true}
              hasRoomMembership={hasRoomMembership}
              connectionStatus={connectionStatus}
            />
          )}
          {activePanel === 'listeners' && (
            <section className="rounded-2xl border border-white/[.07] bg-panel p-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[.2em] text-white/35">
                    The crowd
                  </p>
                  <h2 className="mt-1 font-display text-lg font-bold">Listening now</h2>
                </div>
                <span className="rounded-lg bg-white/[.05] px-2.5 py-1 text-xs font-semibold text-white/50">
                  {room.liveParticipantCount || participants.length}
                </span>
              </div>
              <div className="mt-4 space-y-3">
                {liveParticipants.slice(0, 30).map((participant, index) => {
                  const person = participant.user || participant;
                  return (
                    <div key={person._id || index} className="flex items-center gap-3">
                      <Avatar src={person.avatar} name={person.name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {person.name || person.username}
                        </p>
                        <p className="text-[11px] text-white/35">
                          {participant.role ||
                            (String(room.host?._id) === String(person._id) ? 'host' : 'listener')}
                        </p>
                      </div>
                      {index === 0 && (
                        <span className="rounded-md bg-violet/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-violet">
                          Host
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </aside>
      </div>
      <TrackSearchDrawer
        open={addTrackOpen}
        onClose={() => setAddTrackOpen(false)}
        onAddToQueue={(track) => addMutation.mutate(track)}
        queuePending={addMutation.isPending}
        queue={queue}
        currentTrack={currentTrack}
      />
      <Modal
        open={importPlaylistOpen}
        onClose={() => setImportPlaylistOpen(false)}
        title="Import playlist to queue"
      >
        {playlistChoices.isPending ? (
          <Skeleton className="h-12" />
        ) : playlistChoices.isError ? (
          <ErrorState error={playlistChoices.error} retry={playlistChoices.refetch} />
        ) : playlistChoices.data?.length ? (
          <div className="space-y-4">
            <p className="text-sm text-white/45">
              Tracks already in the queue or currently playing will be skipped.
            </p>
            <Field
              as="select"
              label="Playlist"
              value={importPlaylistId}
              onChange={(event) => setImportPlaylistId(event.target.value)}
            >
              <option value="">Choose a playlist</option>
              {playlistChoices.data.map((playlist) => (
                <option key={playlist._id || playlist.id} value={playlist._id || playlist.id}>
                  {playlist.name}
                </option>
              ))}
            </Field>
            <Button
              className="w-full"
              disabled={!importPlaylistId}
              loading={importPlaylistMutation.isPending}
              onClick={() => importPlaylistMutation.mutate()}
            >
              <ListMusic size={16} /> Import tracks
            </Button>
          </div>
        ) : (
          <EmptyState
            title="No playlists available"
            description="Create or save a playlist before importing it into the room."
            action={
              <Button as={Link} to="/library" onClick={() => setImportPlaylistOpen(false)}>
                Open library
              </Button>
            }
          />
        )}
      </Modal>
      <Modal
        open={saveHistoryOpen}
        onClose={() => setSaveHistoryOpen(false)}
        title="Save played history"
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            saveHistoryMutation.mutate();
          }}
        >
          <Field
            label="Playlist name"
            value={historyPlaylist.name}
            onChange={(event) =>
              setHistoryPlaylist({ ...historyPlaylist, name: event.target.value })
            }
            maxLength={100}
            required
          />
          <Field
            as="textarea"
            label="Description"
            value={historyPlaylist.description}
            onChange={(event) =>
              setHistoryPlaylist({ ...historyPlaylist, description: event.target.value })
            }
            maxLength={500}
            rows={3}
          />
          <label className="flex items-center gap-3 rounded-xl border border-white/[.08] p-3 text-sm text-white/70">
            <input
              type="checkbox"
              className="h-4 w-4 accent-lime-300"
              checked={historyPlaylist.isPublic}
              onChange={(event) =>
                setHistoryPlaylist({ ...historyPlaylist, isPublic: event.target.checked })
              }
            />
            Make this playlist public
          </label>
          <Button
            className="w-full"
            loading={saveHistoryMutation.isPending}
            disabled={!historyPlaylist.name.trim()}
          >
            <Save size={16} /> Save playlist
          </Button>
        </form>
      </Modal>
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Room settings"
        className="ml-auto h-full max-h-none max-w-md self-stretch overflow-y-auto rounded-none rounded-l-3xl"
      >
        {settingsDraft && (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              updateRoomMutation.mutate({
                ...settingsDraft,
                maxParticipants: Number(settingsDraft.maxParticipants),
              });
            }}
          >
            <Field
              label="Room name"
              value={settingsDraft.title}
              onChange={(event) =>
                setSettingsDraft({ ...settingsDraft, title: event.target.value })
              }
              maxLength={100}
            />
            <Field
              as="textarea"
              label="Description"
              value={settingsDraft.description}
              onChange={(event) =>
                setSettingsDraft({ ...settingsDraft, description: event.target.value })
              }
              rows={3}
              maxLength={500}
            />
            <Field
              as="select"
              label="Queue mode"
              value={settingsDraft.queueMode}
              onChange={(event) =>
                setSettingsDraft({ ...settingsDraft, queueMode: event.target.value })
              }
            >
              <option value="host-only">Host only</option>
              <option value="open">Open</option>
              <option value="vote">Vote</option>
            </Field>
            <Field
              type="number"
              label="Room capacity (2–200)"
              min="2"
              max="200"
              value={settingsDraft.maxParticipants}
              onChange={(event) =>
                setSettingsDraft({ ...settingsDraft, maxParticipants: event.target.value })
              }
            />
            <label className="flex items-center gap-3 text-sm text-white/70">
              <input
                type="checkbox"
                checked={settingsDraft.isPublic}
                onChange={(event) =>
                  setSettingsDraft({ ...settingsDraft, isPublic: event.target.checked })
                }
                className="h-4 w-4 accent-lime-300"
              />
              Public and discoverable
            </label>
            <label className="flex items-center gap-3 text-sm text-white/70">
              <input
                type="checkbox"
                checked={settingsDraft.chatEnabled}
                onChange={(event) =>
                  setSettingsDraft({ ...settingsDraft, chatEnabled: event.target.checked })
                }
                className="h-4 w-4 accent-lime-300"
              />
              Enable room chat
            </label>
            <div className="flex flex-wrap gap-3 pt-2">
              <Button loading={updateRoomMutation.isPending}>Save settings</Button>
              <Button
                type="button"
                variant="danger"
                loading={closeRoomMutation.isPending}
                onClick={() => closeRoomMutation.mutate()}
              >
                Close room
              </Button>
            </div>
          </form>
        )}
      </Modal>
      <Modal
        open={roomClosed}
        onClose={() => {
          setRoomClosed(false);
          useRoomStore.getState().clearRoom();
          navigate('/discover');
        }}
        title="This listening room has ended"
      >
        <p className="mb-5 text-sm text-white/55">
          The host closed the room. Your listening session is no longer active.
        </p>
        <Button
          onClick={() => {
            setRoomClosed(false);
            useRoomStore.getState().clearRoom();
            navigate('/discover');
          }}
        >
          Back to discover
        </Button>
      </Modal>
    </div>
  );
}
