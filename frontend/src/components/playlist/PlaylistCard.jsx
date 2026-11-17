import { Link } from 'react-router-dom';
import { Bookmark, Disc3, Music2, Trash2 } from 'lucide-react';

const covers = [
  'from-[#544180] to-[#211c32]',
  'from-[#854d46] to-[#302024]',
  'from-[#556b47] to-[#1b281a]',
  'from-[#3d6381] to-[#182635]',
];

export default function PlaylistCard({ playlist, index = 0, saved = false, onDelete }) {
  const playlistId = playlist._id || playlist.id;
  const trackCount = Array.isArray(playlist.tracks) ? playlist.tracks.length : 0;
  const cover = playlist.coverImage || playlist.coverUrl;

  return (
    <article className="group overflow-hidden rounded-2xl border border-white/[.07] bg-panel transition hover:border-violet/25">
      <Link to={`/library/${playlistId}`} className="block">
        <div
          className={`relative aspect-square overflow-hidden bg-gradient-to-br ${covers[index % covers.length]}`}
        >
          {cover ? (
            <img
              src={cover}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover transition group-hover:scale-105"
            />
          ) : (
            <div className="absolute inset-0 grid place-items-center">
              <Disc3 size={96} strokeWidth={0.7} className="text-white/35" />
            </div>
          )}
          <div className="absolute bottom-4 left-4 grid h-10 w-10 place-items-center rounded-xl bg-black/20 text-white backdrop-blur">
            <Music2 size={18} />
          </div>
        </div>
        <div className="p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="truncate font-display font-bold">{playlist.name}</h2>
            <span className="rounded-md bg-white/[.05] px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-white/40">
              {playlist.isPublic ? 'Public' : 'Private'}
            </span>
          </div>
          <p className="mt-1 line-clamp-2 min-h-9 text-xs leading-relaxed text-white/40">
            {playlist.description || 'A collection of tracks you love.'}
          </p>
          <p className="mt-4 text-xs text-white/35">{trackCount} tracks</p>
        </div>
      </Link>
      <div className="flex items-center justify-between border-t border-white/[.06] px-4 py-3">
        <span className="flex items-center gap-1.5 text-xs text-white/35">
          {saved ? (
            <>
              <Bookmark size={13} /> Saved to library
            </>
          ) : (
            'Your collection'
          )}
        </span>
        {onDelete && (
          <button
            type="button"
            aria-label={`Delete ${playlist.name}`}
            onClick={() => onDelete(playlistId)}
            className="rounded-lg p-2 text-white/30 hover:bg-rose-400/10 hover:text-rose-300"
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
    </article>
  );
}
