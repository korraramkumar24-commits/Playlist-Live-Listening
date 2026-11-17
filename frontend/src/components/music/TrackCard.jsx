import TrackRow from './TrackRow';

export default function TrackCard({ track, actions }) {
  return (
    <div className="overflow-hidden rounded-xl border border-white/[.07]">
      <TrackRow track={track} actions={actions} />
    </div>
  );
}
