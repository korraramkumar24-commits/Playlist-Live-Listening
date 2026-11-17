import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ChevronDown,
  Compass,
  Headphones,
  Home,
  Library,
  LogOut,
  Menu,
  Moon,
  Plus,
  Radio,
  Search,
  Shield,
  Sparkles,
  Sun,
  UserRound,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../store/authStore';
import { useRoomStore } from '../../store/roomStore';
import { authApi } from '../../api/authApi';
import { useRoomSync } from '../../hooks/useRoomSync';
import { disconnectSocket, getSocket } from '../../sockets/socket';
import { formatTime } from '../../utils/formatters';
import Avatar from '../ui/Avatar';
import Badge from '../ui/Badge';
import Button from '../ui/Button';
import Dropdown from '../ui/Dropdown';

const navigation = [
  { to: '/discover?feed=home', label: 'Home', icon: Home, search: '?feed=home' },
  { to: '/discover', label: 'Discover', icon: Compass, search: '' },
  { to: '/library', label: 'Your library', icon: Library },
  { to: '/analytics', label: 'Analytics', icon: Activity },
];

function SocketStatus({ status }) {
  const connected = status === 'connected';
  const connecting = status === 'connecting';
  const label = connected ? 'Live connection' : connecting ? 'Connecting' : 'Reconnecting';
  const Icon = connected ? Wifi : WifiOff;
  return (
    <div
      className="flex items-center gap-2 rounded-full border border-white/[.07] bg-white/[.03] px-2.5 py-2 text-xs text-white/55 sm:px-3"
      aria-live="polite"
      aria-label={label}
      title={label}
    >
      <Icon
        size={14}
        className={
          connected ? 'text-emerald-300' : connecting ? 'animate-pulse text-pink' : 'text-amber-300'
        }
      />
      <span className="hidden sm:inline">{label}</span>
    </div>
  );
}

function MiniRoomBar({ room, roomState, connected }) {
  const playback = roomState?.playbackState || roomState || room?.playbackState || {};
  const track = playback.currentTrack || room?.currentTrack;
  if (!room) return null;
  return (
    <div className="fixed inset-x-3 bottom-3 z-30 mx-auto max-w-3xl sm:inset-x-8 sm:bottom-5">
      <Link
        to={`/room/${room._id || room.id}`}
        className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#211b2c]/95 p-3 shadow-2xl shadow-black/40 backdrop-blur-xl transition hover:border-pink/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink sm:gap-4 sm:p-4"
        aria-label={`Return to ${room.title || 'your listening room'}`}
      >
        {track?.artwork || track?.coverUrl ? (
          <img
            src={track.artwork || track.coverUrl}
            alt=""
            className="h-11 w-11 rounded-xl object-cover sm:h-12 sm:w-12"
          />
        ) : (
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet/30 to-pink/30 text-pink sm:h-12 sm:w-12">
            <Headphones size={19} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-bold text-white">
              {room.title || room.name || 'Your listening room'}
            </span>
            <Badge
              variant={connected ? 'success' : 'neutral'}
              className="hidden shrink-0 sm:inline-flex"
            >
              {connected ? 'LIVE' : 'RECONNECTING'}
            </Badge>
          </span>
          <span className="mt-0.5 block truncate text-xs text-white/45">
            {track?.title
              ? `${track.title}${track.artist ? ` · ${track.artist}` : ''}`
              : 'Return to the room'}
          </span>
        </span>
        {playback.isPlaying && track?.durationMs > 0 && (
          <span className="hidden text-xs tabular-nums text-white/40 md:block">
            {formatTime(Number(playback.positionMs || 0))}
          </span>
        )}
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-pink text-ink">
          <Radio size={17} />
        </span>
      </Link>
    </div>
  );
}

export default function AppLayout() {
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const clearSession = useAuthStore((state) => state.clearSession);
  const room = useRoomStore((state) => state.room);
  const roomState = useRoomStore((state) => state.state);
  const connectionStatus = useRoomStore((state) => state.connectionStatus);
  const setConnectionStatus = useRoomStore((state) => state.setConnectionStatus);
  const clearRoom = useRoomStore((state) => state.clearRoom);
  const location = useLocation();
  const navigate = useNavigate();
  const tokenRef = useRef(accessToken);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [light, setLight] = useState(false);
  const inRoomPage = location.pathname.startsWith('/room/');
  useRoomSync(room?._id || room?.id);

  useEffect(() => {
    if (!accessToken) {
      setConnectionStatus('disconnected');
      return undefined;
    }
    const socket = getSocket();
    if (!socket) return undefined;
    const tokenChanged = Boolean(tokenRef.current && tokenRef.current !== accessToken);
    tokenRef.current = accessToken;
    socket.auth = { token: accessToken };
    if (tokenChanged && socket.connected) socket.disconnect();
    const onConnect = () => setConnectionStatus('connected');
    const onDisconnect = () => setConnectionStatus(socket.active ? 'connecting' : 'disconnected');
    const onConnectError = () => setConnectionStatus('error');
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    if (!socket.connected) {
      setConnectionStatus('connecting');
      socket.connect();
    }
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
    };
  }, [accessToken, setConnectionStatus]);

  const logout = async () => {
    try {
      await authApi.logout();
    } catch {
      toast.error('Server logout failed. Your local session was still cleared.');
    } finally {
      disconnectSocket();
      clearRoom();
      clearSession();
      navigate('/auth/login');
    }
  };

  const submitSearch = (event) => {
    event.preventDefault();
    const query = search.trim();
    navigate(query ? `/discover?q=${encodeURIComponent(query)}` : '/discover');
    setMobileOpen(false);
  };

  const sidebar = (
    <>
      <div className="flex h-[76px] items-center gap-3 px-6">
        <div className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-violet to-pink text-white shadow-glow">
          <Headphones size={21} strokeWidth={2.6} />
        </div>
        <div>
          <div className="font-display text-lg font-extrabold tracking-tight">sidestage</div>
          <div className="text-[10px] font-semibold uppercase tracking-[.2em] text-white/40">
            listen together
          </div>
        </div>
        <button
          className="ml-auto rounded-lg p-2 text-muted lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
        >
          <X size={19} />
        </button>
      </div>
      <div className="px-4 pt-6">
        <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[.2em] text-white/30">
          Menu
        </p>
        <nav aria-label="Main navigation" className="space-y-1">
          {navigation.map(({ to, label, icon: Icon, search: activeSearch }) => (
            <NavLink
              key={label}
              to={to}
              onClick={() => setMobileOpen(false)}
              className={() => {
                const active =
                  location.pathname === '/discover'
                    ? (location.search || '') === activeSearch
                    : location.pathname === to;
                return `flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold transition ${active ? 'bg-pink/10 text-pink' : 'text-white/55 hover:bg-white/[.05] hover:text-white'}`;
              }}
            >
              <Icon size={18} /> {label}
            </NavLink>
          ))}
          <NavLink
            to="/assistant"
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold transition ${isActive ? 'bg-pink/10 text-pink' : 'text-white/55 hover:bg-white/[.05] hover:text-white'}`
            }
          >
            <Sparkles size={18} /> Ask the DJ
          </NavLink>
          {user?.role === 'admin' && (
            <NavLink
              to="/admin"
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold transition ${isActive ? 'bg-pink/10 text-pink' : 'text-white/55 hover:bg-white/[.05] hover:text-white'}`
              }
            >
              <Shield size={18} /> Admin
            </NavLink>
          )}
        </nav>
      </div>
      <div className="mx-4 mt-8 rounded-2xl border border-white/[.06] bg-white/[.025] p-4">
        <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-violet/15 text-violet">
          <Sparkles size={16} />
        </div>
        <p className="text-sm font-bold">Make it a moment</p>
        <p className="mt-1 text-xs leading-relaxed text-white/40">
          Start a room and bring your people into the same song.
        </p>
        <Button
          as={Link}
          to="/discover?create=1"
          variant="secondary"
          size="sm"
          className="mt-4 w-full justify-center"
          onClick={() => setMobileOpen(false)}
        >
          <Plus size={15} /> Start a room
        </Button>
      </div>
      <div className="mt-auto border-t border-white/[.06] p-4">
        <div className="flex items-center gap-3 rounded-xl p-2">
          <Avatar src={user?.avatar} name={user?.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{user?.name || 'Listener'}</p>
            <p className="truncate text-xs text-white/40">@{user?.username || 'listener'}</p>
          </div>
          <button
            onClick={logout}
            className="rounded-lg p-2 text-white/40 transition hover:bg-white/10 hover:text-white"
            aria-label="Sign out"
          >
            <LogOut size={17} />
          </button>
        </div>
      </div>
    </>
  );

  const menuItemClass =
    'flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-white/70 hover:bg-white/[.07] hover:text-white';
  return (
    <div className={`${light ? 'theme-light' : ''} min-h-screen`}>
      <div className="flex min-h-screen bg-ink text-white">
        <aside className="fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r border-white/[.06] bg-[#15111c] lg:flex">
          {sidebar}
        </aside>
        {mobileOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/70 lg:hidden"
            onMouseDown={(event) => event.target === event.currentTarget && setMobileOpen(false)}
          >
            <aside className="flex h-full w-[280px] flex-col border-r border-white/10 bg-[#15111c]">
              {sidebar}
            </aside>
          </div>
        )}
        <div className="min-w-0 flex-1 lg:pl-[248px]">
          <header className="sticky top-0 z-30 flex h-[76px] items-center gap-3 border-b border-white/[.06] bg-ink/90 px-4 backdrop-blur-xl sm:gap-4 sm:px-8">
            <button
              className="rounded-xl p-2 text-white/70 hover:bg-white/10 lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Menu size={21} />
            </button>
            <Link
              to="/discover"
              className="flex items-center gap-2 font-display font-extrabold tracking-tight"
            >
              <Headphones size={19} className="text-pink" /> sidestage
            </Link>
            <button
              type="button"
              aria-label="Search rooms"
              onClick={() => navigate('/discover')}
              className="grid h-10 w-10 place-items-center rounded-xl text-white/55 hover:bg-white/[.05] md:hidden"
            >
              <Search size={18} />
            </button>
            <form onSubmit={submitSearch} role="search" className="hidden w-full max-w-md md:block">
              <label className="flex h-10 items-center gap-2 rounded-xl border border-white/[.07] bg-white/[.03] px-3 text-white/40 transition focus-within:border-pink/50 focus-within:ring-2 focus-within:ring-pink/10">
                <Search size={16} />
                <input
                  aria-label="Search rooms"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search rooms, people, sounds"
                  className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35"
                />
                <kbd className="hidden rounded border border-white/10 px-1.5 py-0.5 text-[10px] lg:inline">
                  Enter
                </kbd>
              </label>
            </form>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <SocketStatus status={connectionStatus} />
              <Button as={Link} to="/discover?create=1" size="sm" className="hidden sm:inline-flex">
                <Plus size={15} /> Create room
              </Button>
              <Button
                as={Link}
                to="/discover?create=1"
                size="sm"
                className="sm:hidden"
                aria-label="Create room"
              >
                <Plus size={17} />
              </Button>
              <button
                aria-label="Toggle color theme"
                onClick={() => setLight((value) => !value)}
                className="grid h-10 w-10 place-items-center rounded-xl border border-white/[.07] text-white/55 hover:bg-white/[.05]"
              >
                {light ? <Moon size={17} /> : <Sun size={17} />}
              </button>
              <Dropdown
                align="right"
                className="hidden sm:block"
                trigger={
                  <button
                    className="flex items-center gap-2 rounded-xl p-1.5 text-white/75 hover:bg-white/[.05]"
                    aria-label="Open user menu"
                  >
                    <Avatar src={user?.avatar} name={user?.name} size="sm" />
                    <ChevronDown size={15} />
                  </button>
                }
              >
                <Link role="menuitem" to="/profile" className={menuItemClass}>
                  <UserRound size={16} /> Profile
                </Link>
                <Link role="menuitem" to="/library" className={menuItemClass}>
                  <Library size={16} /> Your library
                </Link>
                <button role="menuitem" onClick={logout} className={menuItemClass}>
                  <LogOut size={16} /> Sign out
                </button>
              </Dropdown>
            </div>
          </header>
          <main
            className={`mx-auto w-full max-w-[1500px] px-4 py-7 sm:px-8 sm:py-10 ${room && !inRoomPage ? 'pb-28 sm:pb-32' : ''}`}
          >
            <Outlet />
          </main>
          <footer className="px-8 pb-8 text-center text-xs text-white/25">
            Good music gets better together.
          </footer>
        </div>
      </div>
      {!inRoomPage && room && roomState?.isActive !== false && room.isActive !== false && (
        <MiniRoomBar
          room={room}
          roomState={roomState}
          connected={connectionStatus === 'connected'}
        />
      )}
    </div>
  );
}
