import { AlertTriangle, RefreshCw } from 'lucide-react';
import Button from './Button';

export default function ErrorState({ error, retry }) {
  return (
    <div
      role="alert"
      className="flex items-center gap-4 rounded-2xl border border-rose-300/15 bg-rose-300/[.06] p-5"
    >
      <AlertTriangle className="shrink-0 text-rose-300" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">We couldn't load this right now</p>
        <p className="mt-1 truncate text-sm text-white/50">
          {error?.message || 'Check your connection and try again.'}
        </p>
      </div>
      {retry && (
        <Button variant="ghost" size="sm" onClick={retry}>
          <RefreshCw size={15} /> Retry
        </Button>
      )}
    </div>
  );
}
