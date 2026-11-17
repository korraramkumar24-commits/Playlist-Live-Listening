import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, LoaderCircle } from 'lucide-react';
import { musicApi } from '../api/musicApi';
import Button from '../components/ui/Button';
import { getErrorMessage } from '../api/client';

export default function MusicCallbackPage() {
  const { provider } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const complete = async () => {
      const providerError = searchParams.get('error');
      const code = searchParams.get('code');
      const state = searchParams.get('state');
      if (providerError) throw new Error(`Provider authorization failed: ${providerError}`);
      if (!code || !state)
        throw new Error('The music provider returned an incomplete authorization response.');
      await musicApi.callback(provider, { code, state });
      if (!active) return;
      client.invalidateQueries({ queryKey: ['music-connections'] });
      setStatus('success');
      const savedPath = sessionStorage.getItem('musicConnectReturnTo');
      const returnTo =
        savedPath?.startsWith('/') && !savedPath.startsWith('//') ? savedPath : '/profile';
      sessionStorage.removeItem('musicConnectReturnTo');
      window.setTimeout(() => navigate(returnTo, { replace: true }), 1800);
    };
    complete().catch((callbackError) => {
      if (!active) return;
      setError(getErrorMessage(callbackError));
      setStatus('error');
    });
    return () => {
      active = false;
    };
  }, [client, navigate, provider, searchParams]);

  return (
    <main className="grid min-h-screen place-items-center bg-ink px-5 text-white">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-panel p-8 text-center shadow-2xl">
        {status === 'loading' ? (
          <>
            <LoaderCircle className="mx-auto animate-spin text-accent" size={32} />
            <h1 className="mt-5 font-display text-2xl font-bold">Connecting {provider}…</h1>
            <p className="mt-2 text-sm text-white/45">Completing the secure account connection.</p>
          </>
        ) : status === 'success' ? (
          <>
            <CheckCircle2 className="mx-auto text-accent" size={36} />
            <h1 className="mt-5 font-display text-2xl font-bold">Account connected</h1>
            <p className="mt-2 text-sm text-white/45">Returning to where you left off…</p>
          </>
        ) : (
          <>
            <AlertCircle className="mx-auto text-rose-300" size={36} />
            <h1 className="mt-5 font-display text-2xl font-bold">Could not connect account</h1>
            <p className="mt-2 break-words text-sm text-rose-200/80">{error}</p>
            <Button as={Link} to="/profile" className="mt-6">
              Return to settings
            </Button>
          </>
        )}
      </section>
    </main>
  );
}
