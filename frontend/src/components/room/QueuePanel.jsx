import { useMemo } from 'react';
import {
  DndContext,
  KeyboardSensor,
  closestCenter,
  PointerSensor,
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
import { AnimatePresence, motion } from 'framer-motion';
import { GripVertical, ListMusic, Minus, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import ErrorState from '../ui/ErrorState';
import Skeleton from '../ui/Skeleton';
import { formatTime } from '../../utils/formatters';

function SortableQueueItem({
  item,
  index,
  isHost,
  currentUserId,
  currentTrackId,
  onVote,
  onRemove,
  isVoting,
}) {
  const id = String(item._id || item.id);
  const track = item.track || item;
  const addedBy = item.addedBy || {};
  const addedById = String(addedBy._id || addedBy.id || '');
  const canRemove = isHost || addedById === String(currentUserId);
  const isCurrent = String(track._id || track.id || '') === String(currentTrackId || '');
  const vote = Number(item.userVote || 0);
  const score = Number(item.score ?? Number(item.upvotes || 0) - Number(item.downvotes || 0));
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: !isHost,
  });

  return (
    <motion.li
      ref={setNodeRef}
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.18 }}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`group flex items-center gap-2 rounded-xl border px-2 py-2.5 transition sm:gap-3 sm:px-3 ${
        isDragging
          ? 'z-10 border-accent/40 bg-[#292933] shadow-xl'
          : isCurrent
            ? 'border-accent/20 bg-accent/[.06]'
            : 'border-transparent hover:border-white/[.06] hover:bg-white/[.035]'
      }`}
    >
      {isHost ? (
        <button
          type="button"
          aria-label={`Reorder ${track.title}`}
          className="touch-none rounded-md p-1 text-white/25 hover:bg-white/[.06] hover:text-white/70"
          {...attributes}
          {...listeners}
        >
          <GripVertical size={17} />
        </button>
      ) : (
        <span className="w-4 text-center text-xs tabular-nums text-white/30">
          {String(index + 1).padStart(2, '0')}
        </span>
      )}
      <img
        src={track.coverUrl || track.artwork || ''}
        alt=""
        className="h-10 w-10 shrink-0 rounded-lg bg-white/[.06] object-cover"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-semibold">{track.title || 'Unknown track'}</p>
          {index === 0 && !isCurrent && (
            <span className="shrink-0 rounded-full bg-accent/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-accent">
              Up next
            </span>
          )}
          {isCurrent && (
            <span className="shrink-0 rounded-full bg-violet/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-violet">
              Playing
            </span>
          )}
        </div>
        <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-white/40">
          <span className="truncate">{track.artist || 'Unknown artist'}</span>
          <span aria-hidden="true">·</span>
          <Avatar
            src={addedBy.avatar}
            name={addedBy.name || addedBy.username}
            size="sm"
            className="h-5 w-5 text-[8px]"
          />
          <span className="truncate">
            Added by {addedBy.name || addedBy.username || 'listener'}
          </span>
        </div>
      </div>
      <span className="hidden shrink-0 text-xs tabular-nums text-white/35 md:inline">
        {formatTime(track.durationMs)}
      </span>
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          aria-label={`${vote === 1 ? 'Remove upvote' : 'Upvote'} ${track.title}`}
          aria-pressed={vote === 1}
          disabled={isVoting}
          onClick={() => onVote(item, 1)}
          className={`rounded-lg p-2 transition hover:bg-accent/10 ${
            vote === 1 ? 'text-accent' : 'text-white/40 hover:text-accent'
          }`}
        >
          <ThumbsUp size={15} />
        </button>
        <span className="min-w-5 text-center text-xs font-semibold tabular-nums text-white/70">
          {score}
        </span>
        <button
          type="button"
          aria-label={`${vote === -1 ? 'Remove downvote' : 'Downvote'} ${track.title}`}
          aria-pressed={vote === -1}
          disabled={isVoting}
          onClick={() => onVote(item, -1)}
          className={`rounded-lg p-2 transition hover:bg-rose-400/10 ${
            vote === -1 ? 'text-rose-300' : 'text-white/40 hover:text-rose-300'
          }`}
        >
          <ThumbsDown size={15} />
        </button>
      </div>
      {canRemove && (
        <button
          type="button"
          aria-label={`Remove ${track.title} from queue`}
          onClick={() => onRemove(item)}
          className="rounded-lg p-2 text-white/30 opacity-100 transition hover:bg-rose-400/10 hover:text-rose-300 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
        >
          <Trash2 size={15} />
        </button>
      )}
    </motion.li>
  );
}

export default function QueuePanel({
  items = [],
  history = [],
  isLoading,
  error,
  onRetry,
  isHost = false,
  currentUserId,
  currentTrackId,
  onVote,
  onRemove,
  isVoting = false,
  onReorder,
  onAdd,
  canAdd = true,
  canReorder = false,
  reorderPending = false,
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const itemIds = useMemo(() => items.map((item) => String(item._id || item.id)), [items]);

  const handleDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id || !canReorder || reorderPending) return;
    const oldIndex = itemIds.indexOf(String(active.id));
    const newIndex = itemIds.indexOf(String(over.id));
    if (oldIndex >= 0 && newIndex >= 0) onReorder(String(active.id), newIndex, oldIndex);
  };

  return (
    <section className="rounded-2xl border border-white/[.07] bg-panel p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.2em] text-white/35">The lineup</p>
          <h2 className="mt-1 font-display text-xl font-bold">
            Up next <span className="ml-1 text-sm font-medium text-white/35">({items.length})</span>
          </h2>
        </div>
        <Button size="sm" onClick={onAdd} disabled={!canAdd}>
          <ListMusic size={15} /> Add track
        </Button>
      </div>
      {!canAdd && (
        <p className="mb-3 rounded-lg bg-white/[.035] px-3 py-2 text-xs text-white/40">
          This room is host-curated. Ask the host to add tracks.
        </p>
      )}
      {canReorder && items.length > 1 && (
        <p className="mb-3 text-[11px] text-white/35">Drag tracks to change their order.</p>
      )}
      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : error ? (
        <ErrorState error={error} retry={onRetry} />
      ) : items.length ? (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={itemIds} strategy={verticalListSortingStrategy}>
            <ul className="space-y-1">
              <AnimatePresence initial={false}>
                {items.map((item, index) => (
                  <SortableQueueItem
                    key={String(item._id || item.id)}
                    item={item}
                    index={index}
                    isHost={isHost}
                    currentUserId={currentUserId}
                    currentTrackId={currentTrackId}
                    onVote={onVote}
                    onRemove={onRemove}
                    isVoting={isVoting}
                  />
                ))}
              </AnimatePresence>
            </ul>
          </SortableContext>
        </DndContext>
      ) : (
        <EmptyState
          title="The queue is open"
          description="Add a track to start shaping the room's next moment."
        />
      )}
      {history.length > 0 && (
        <details className="mt-5 border-t border-white/[.07] pt-4">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-white/60">
            <Minus size={15} /> Recently played{' '}
            <span className="text-white/30">({history.length})</span>
          </summary>
          <ul className="mt-3 space-y-2">
            {history.slice(0, 10).map((entry, index) => {
              const track = entry.track || entry;
              return (
                <li
                  key={String(entry._id || track._id || `${track.title}-${index}`)}
                  className="flex items-center gap-3"
                >
                  <img
                    src={track.coverUrl || track.artwork || ''}
                    alt=""
                    className="h-8 w-8 rounded-md bg-white/[.06] object-cover"
                  />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-white/65">
                    {track.title || 'Unknown track'}{' '}
                    <span className="text-white/35">· {track.artist || 'Unknown artist'}</span>
                  </span>
                  <span className="text-[10px] text-white/30">
                    {entry.playedAt
                      ? new Date(entry.playedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
}
