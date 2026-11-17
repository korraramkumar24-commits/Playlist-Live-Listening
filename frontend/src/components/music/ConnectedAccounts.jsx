import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ExternalLink, Unplug } from 'lucide-react';
import toast from 'react-hot-toast';
import { musicApi } from '../../api/musicApi';
import { getErrorMessage } from '../../api/client';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import ErrorState from '../ui/ErrorState';
import Skeleton from '../ui/Skeleton';

export default function ConnectedAccounts() {
  const client = useQueryClient();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const query = useQuery({
    queryKey: ['music-connections'],
    queryFn: musicApi.connections,
    select: (result) => result?.connections || [],
  });
  const connect = useMutation({
    mutationFn: () => musicApi.connectUrl('spotify'),
    onSuccess: (result) => {
      const url = result?.url || result?.authorizationUrl;
      if (!url) {
        toast.error('Spotify did not return an authorization link.');
        return;
      }
      sessionStorage.setItem(
        'musicConnectReturnTo',
        window.location.pathname + window.location.search
      );
      window.location.assign(url);
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const disconnect = useMutation({
    mutationFn: () => musicApi.disconnect('spotify'),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['music-connections'] });
      setConfirmDisconnect(false);
      toast.success('Spotify disconnected.');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const connected = query.data?.some(
    (connection) => connection.provider === 'spotify' && connection.isConnected
  );

  return (
    <>
      <section className="rounded-2xl border border-white/[.07] bg-panel p-6 xl:col-start-2">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold">Connected accounts</h2>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-white/45">
              Connect Spotify for your music account. You can still search and play previews with
              the no-account iTunes provider.
            </p>
          </div>
          <div className="flex min-h-14 items-center gap-2 rounded-xl border border-white/[.07] bg-white/[.025] px-3 py-2.5">
            <span
              className="grid h-8 w-8 place-items-center rounded-full bg-[#1ed760] font-black text-[#101010]"
              aria-hidden="true"
            >
              S
            </span>
            <div className="mr-3">
              <p className="text-sm font-semibold">Spotify</p>
              <p className="flex items-center gap-1 text-[11px] text-white/40">
                {query.isPending ? (
                  'Checking connection…'
                ) : query.isError ? (
                  'Connection status unavailable'
                ) : connected ? (
                  <>
                    <Check size={11} className="text-accent" /> Connected
                  </>
                ) : (
                  'Not connected'
                )}
              </p>
            </div>
            {query.isPending ? (
              <Skeleton className="h-9 w-24" />
            ) : query.isError ? (
              <Button size="sm" variant="secondary" onClick={() => query.refetch()}>
                Retry
              </Button>
            ) : connected ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setConfirmDisconnect(true)}
                disabled={disconnect.isPending}
              >
                <Unplug size={14} /> Disconnect
              </Button>
            ) : (
              <Button size="sm" loading={connect.isPending} onClick={() => connect.mutate()}>
                <ExternalLink size={14} /> Connect
              </Button>
            )}
          </div>
        </div>
      </section>
      <ConfirmDialog
        open={confirmDisconnect}
        onClose={() => setConfirmDisconnect(false)}
        onConfirm={() => disconnect.mutate()}
        title="Disconnect Spotify?"
        description="Your saved Spotify account connection and provider tokens will be removed."
        confirmLabel="Disconnect"
        loading={disconnect.isPending}
      />
    </>
  );
}
