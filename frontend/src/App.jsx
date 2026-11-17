import { lazy, Suspense, useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';
import { authApi } from './api/authApi';
import { useAuthStore } from './store/authStore';
import AppLayout from './components/layout/AppLayout';
import ProtectedRoute from './routes/ProtectedRoute';
import RoleRoute from './routes/RoleRoute';
import AuthPage from './pages/AuthPage';
import Button from './components/ui/Button';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { getErrorMessage } from './api/client';

const DiscoverPage = lazy(() => import('./pages/DiscoverPage'));
const RoomPage = lazy(() => import('./pages/RoomPage'));
const LibraryPage = lazy(() => import('./pages/LibraryPage'));
const PlaylistPage = lazy(() => import('./pages/PlaylistPage'));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'));
const AssistantPage = lazy(() => import('./pages/AssistantPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const PublicProfilePage = lazy(() => import('./pages/PublicProfilePage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const MusicCallbackPage = lazy(() => import('./pages/MusicCallbackPage'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15000 },
    mutations: { retry: 0 },
  },
});

function SessionBootstrap() {
  const hydrated = useAuthStore((state) => state.hydrated);
  const setSession = useAuthStore((state) => state.setSession);
  const setUser = useAuthStore((state) => state.setUser);
  const clearSession = useAuthStore((state) => state.clearSession);
  const setBootstrapped = useAuthStore((state) => state.setBootstrapped);
  const started = useRef(false);

  useEffect(() => {
    if (!hydrated || started.current) return;
    started.current = true;
    const restoreSession = async () => {
      try {
        let accessToken = useAuthStore.getState().accessToken;
        let refreshToken = useAuthStore.getState().refreshToken;
        if (!accessToken && refreshToken) {
          const tokens = await authApi.refresh(refreshToken);
          accessToken = tokens.accessToken;
          refreshToken = tokens.refreshToken;
          if (!accessToken || !refreshToken)
            throw new Error('Session refresh response was incomplete.');
          setSession({ accessToken, refreshToken });
        }
        if (accessToken) {
          const result = await authApi.me();
          if (result?.user) setUser(result.user);
        }
      } catch (error) {
        if (error.response?.status === 403 || error.response?.status === 401) {
          clearSession();
          toast.error(getErrorMessage(error));
        } else {
          const state = useAuthStore.getState();
          state.setUser(null);
          state.setTokens({ accessToken: null, refreshToken: state.refreshToken });
          if (!error.response) {
            console.error('Unable to restore the authenticated session', error);
          }
          toast.error(getErrorMessage(error));
        }
      } finally {
        setBootstrapped(true);
      }
    };
    restoreSession();
  }, [hydrated, setBootstrapped, setSession, setUser, clearSession]);
  return null;
}

function NotFound() {
  return (
    <div className="grid min-h-screen place-items-center bg-ink px-6 text-center text-white">
      <div>
        <p className="font-display text-7xl font-extrabold text-accent">404</p>
        <h1 className="mt-4 font-display text-2xl font-bold">Lost in the tracklist?</h1>
        <p className="mt-2 text-white/45">This page doesn't seem to be in the queue.</p>
        <Button as={Link} to="/discover" className="mt-6">
          Back to discover
        </Button>
      </div>
    </div>
  );
}

function RootRedirect() {
  const bootstrapped = useAuthStore((state) => state.bootstrapped);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  if (!bootstrapped) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink text-sm text-white/50">
        Restoring your listening space…
      </div>
    );
  }
  return <Navigate to={isAuthenticated ? '/discover' : '/auth/login'} replace />;
}

function AuthBootstrapGate() {
  const bootstrapped = useAuthStore((state) => state.bootstrapped);
  if (!bootstrapped) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink text-sm text-white/50">
        Restoring your listening space…
      </div>
    );
  }
  return <Outlet />;
}

export default function App() {
  const hydrated = useAuthStore((state) => state.hydrated);
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SessionBootstrap />
        {hydrated && (
          <ErrorBoundary>
            <Suspense
              fallback={
                <div className="grid min-h-screen place-items-center bg-ink text-sm text-white/50">
                  Loading your listening space…
                </div>
              }
            >
              <Routes>
                <Route path="/" element={<RootRedirect />} />
                <Route element={<AuthBootstrapGate />}>
                  <Route path="/auth/login" element={<AuthPage mode="login" />} />
                  <Route path="/auth/register" element={<AuthPage mode="register" />} />
                  <Route path="/auth/forgot-password" element={<AuthPage mode="forgot" />} />
                  <Route path="/auth/reset-password/:token" element={<AuthPage mode="reset" />} />
                </Route>
                <Route path="/u/:id" element={<PublicProfilePage />} />
                <Route element={<ProtectedRoute />}>
                  <Route path="/connect/callback/:provider" element={<MusicCallbackPage />} />
                  <Route element={<AppLayout />}>
                    <Route path="/discover" element={<DiscoverPage />} />
                    <Route path="/room/:roomId" element={<RoomPage />} />
                    <Route path="/library" element={<LibraryPage />} />
                    <Route path="/library/:playlistId" element={<PlaylistPage />} />
                    <Route path="/analytics" element={<AnalyticsPage />} />
                    <Route path="/assistant" element={<AssistantPage />} />
                    <Route path="/profile" element={<ProfilePage />} />
                    <Route element={<RoleRoute role="admin" />}>
                      <Route path="/admin" element={<AdminPage />} />
                    </Route>
                  </Route>
                </Route>
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        )}
        <Toaster
          position="top-right"
          toastOptions={{
            duration: 3500,
            style: {
              background: '#202027',
              color: '#fff',
              border: '1px solid #ffffff16',
              borderRadius: 14,
            },
          }}
        />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
