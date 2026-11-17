import { Pause, Play } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatTime } from '../../utils/formatters';
import { usePreviewPlayer } from '../../hooks/usePreviewPlayer';

export default function TrackRow({ track, actions, compact = false }) {
  const player = usePreviewPlayer();
  const trackId = `${track.provider}:${track.externalId}`;
  const canPreview = Boolean(track.previewUrl);
  const isPlaying = player.trackId === trackId && player.isPlaying;

  const toggle = async () => {
    try {
      await player.toggle(trackId, track.previewUrl);
    } catch (error) {
      toast.error(error.message || 'Preview could not be played.');
    }
  };

  return (
    <article className="flex min-w-0 items-center gap-3 bg-panel p-3">
      <img
        src={track.artwork || ''}
        alt=""
        loading="lazy"
        className={`${compact ? 'h-10 w-10' : 'h-12 w-12'} shrink-0 rounded-lg bg-white/[.06] object-cover`}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{track.title || 'Untitled'}</p>
        <p className="truncate text-xs text-white/40">
          {track.artist || 'Unknown artist'}
          {track.durationMs ? ` · ${formatTime(track.durationMs)}` : ''}
          {track.album ? ` · ${track.album}` : ''}
        </p>
      </div>
      <button
        type="button"
        aria-label={`${isPlaying ? 'Pause' : 'Play'} preview for ${track.title}`}
        title={canPreview ? 'Play preview' : 'No preview available'}
        disabled={!canPreview}
        onClick={toggle}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white/60 hover:bg-white/[.06] hover:text-accent disabled:cursor-not-allowed disabled:opacity-25"
      >
        {isPlaying ? <Pause size={15} /> : <Play size={15} />}
      </button>
      {actions}
    </article>
  );
}
