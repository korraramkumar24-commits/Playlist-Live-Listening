import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Flag, MessageCircle, Pin, Reply, Send, Smile, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { chatApi } from '../../api/chatApi';
import { getErrorMessage } from '../../api/client';
import { moderationApi } from '../../api/moderationApi';
import { socketEvents } from '../../sockets/events';
import { getSocket } from '../../sockets/socket';
import Avatar from '../ui/Avatar';
import ErrorState from '../ui/ErrorState';
import Skeleton from '../ui/Skeleton';

const PAGE_SIZE = 40;
const MAX_MESSAGE_LENGTH = 1000;
const QUICK_EMOJIS = ['❤️', '😂', '🔥', '👏', '🎵', '🙌'];
const COMPOSER_EMOJIS = ['😀', '😂', '😍', '🥹', '😎', '🔥', '❤️', '👏', '🎵', '🎧', '🙌', '✨'];

const idOf = (value) => String(value?._id || value?.id || value || '');

function appendMessage(queryClient, roomId, message) {
  if (!message?._id) return;
  queryClient.setQueryData(['messages', roomId], (current) => {
    if (!current?.pages?.length) return current;
    const alreadyPresent = current.pages.some((page) =>
      page.messages?.some((item) => idOf(item) === idOf(message))
    );
    if (alreadyPresent) return current;
    const pages = [...current.pages];
    pages[0] = {
      ...pages[0],
      messages: [message, ...(pages[0].messages || [])],
    };
    return { ...current, pages };
  });
}

function updateMessage(queryClient, roomId, messageId, updater) {
  queryClient.setQueryData(['messages', roomId], (current) => {
    if (!current?.pages) return current;
    return {
      ...current,
      pages: current.pages.map((page) => ({
        ...page,
        messages: (page.messages || []).map((message) =>
          idOf(message) === idOf(messageId) ? updater(message) : message
        ),
      })),
    };
  });
}

function MessageBubble({
  message,
  currentUserId,
  hostId,
  roleByUserId,
  canModerate,
  onReply,
  onReact,
  onDelete,
  onPin,
  onReport,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const authorId = idOf(message.user);
  const isOwnMessage = authorId === idOf(currentUserId);
  const isSystem = message.type && message.type !== 'user';
  const role = roleByUserId.get(authorId) || (authorId === idOf(hostId) ? 'host' : null);
  const canDelete = !message.isDeleted && (isOwnMessage || canModerate);
  const canPin = !message.isDeleted && canModerate;
  const reply = message.replyTo;

  if (isSystem) {
    return (
      <div className="py-1 text-center text-xs text-white/40" role="status">
        {message.content || message.text || message.metadata?.text || 'Room activity'}
      </div>
    );
  }

  return (
    <article
      className="group flex gap-2.5"
      aria-label={`Message from ${message.user?.name || 'Listener'}`}
    >
      <Avatar
        src={message.user?.avatar}
        name={message.user?.name}
        size="sm"
        className="mt-0.5 h-8 w-8 shrink-0"
      />
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-xs font-bold">
            {message.user?.name || message.user?.username || 'Listener'}
          </span>
          {role && (
            <span className="rounded-full bg-accent/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-accent">
              {role}
            </span>
          )}
          {message.isPinned && (
            <span className="inline-flex items-center gap-1 text-[10px] text-accent">
              <Pin size={10} /> Pinned
            </span>
          )}
          <time className="text-[10px] text-white/25" dateTime={message.createdAt}>
            {message.createdAt
              ? new Date(message.createdAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : 'now'}
          </time>
        </div>
        {reply && (
          <div className="mb-1.5 border-l-2 border-accent/40 pl-2 text-[11px] text-white/40">
            Replying to {reply.user?.name || 'Listener'}:{' '}
            <span className="text-white/55">
              {reply.isDeleted ? '[This message was deleted]' : reply.content || reply.text}
            </span>
          </div>
        )}
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-white/70">
          {message.isDeleted ? '[This message was deleted]' : message.content || message.text}
        </p>
        {!message.isDeleted && message.reactions?.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {message.reactions.map((reaction) => {
              const reacted = (reaction.users || []).some(
                (item) => idOf(item) === idOf(currentUserId)
              );
              return (
                <button
                  key={reaction.emoji}
                  type="button"
                  aria-label={`${reaction.emoji} reaction, ${reaction.count || reaction.users?.length || 0} people`}
                  aria-pressed={reacted}
                  onClick={() => onReact(message, reaction.emoji)}
                  className={`rounded-full border px-2 py-0.5 text-xs transition ${
                    reacted
                      ? 'border-accent/40 bg-accent/10 text-accent'
                      : 'border-white/10 bg-white/[.03] text-white/60 hover:bg-white/[.08]'
                  }`}
                >
                  {reaction.emoji} {reaction.count || reaction.users?.length || 0}
                </button>
              );
            })}
          </div>
        )}
        {!message.isDeleted && (
          <div className="mt-1 flex items-center gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
            <button
              type="button"
              aria-label="Reply to message"
              onClick={() => onReply(message)}
              className="rounded-md p-1 text-white/35 hover:bg-white/[.06] hover:text-white/80"
            >
              <Reply size={13} />
            </button>
            <button
              type="button"
              aria-label="Add reaction"
              onClick={() => onReact(message, '❤️')}
              className="rounded-md p-1 text-white/35 hover:bg-white/[.06] hover:text-white/80"
            >
              <Smile size={13} />
            </button>
            <button
              type="button"
              aria-label="Message actions"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
              className="rounded-md px-2 py-1 text-[10px] text-white/35 hover:bg-white/[.06] hover:text-white/80"
            >
              More
            </button>
            {menuOpen && (
              <div className="flex flex-wrap items-center gap-1">
                {canPin && (
                  <button
                    type="button"
                    onClick={() => {
                      onPin(message);
                      setMenuOpen(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] text-white/60 hover:bg-white/[.06]"
                  >
                    <Pin size={11} /> {message.isPinned ? 'Unpin' : 'Pin'}
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => {
                      onDelete(message);
                      setMenuOpen(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] text-rose-300 hover:bg-rose-400/10"
                  >
                    <Trash2 size={11} /> Delete
                  </button>
                )}
                {!isOwnMessage && (
                  <button
                    type="button"
                    onClick={() => {
                      onReport(message);
                      setMenuOpen(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] text-white/60 hover:bg-white/[.06]"
                  >
                    <Flag size={11} /> Report
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export default function ChatPanel({
  roomId,
  user,
  role,
  hostId,
  participants = [],
  enabled = true,
  hasRoomMembership = true,
  connectionStatus,
}) {
  const queryClient = useQueryClient();
  const socketRef = useRef(null);
  const scrollRef = useRef(null);
  const pendingScrollHeight = useRef(null);
  const typingTimer = useRef(null);
  const typingClearTimers = useRef(new Map());
  const sentAt = useRef([]);
  const shouldStickToBottom = useRef(true);
  const previousMessageCount = useRef(0);
  const [replyTo, setReplyTo] = useState(null);
  const [chatText, setChatText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [newMessages, setNewMessages] = useState(0);
  const [typingUsers, setTypingUsers] = useState([]);
  const [mutedNotice, setMutedNotice] = useState('');
  const [rateLimitSeconds, setRateLimitSeconds] = useState(0);
  const isModerator = role === 'host' || role === 'co-host' || user?.role === 'admin';
  const roleByUserId = useMemo(() => {
    const roles = new Map();
    participants.forEach((participant) => {
      const participantId = idOf(participant.user || participant.userId);
      if (participantId && participant.role) roles.set(participantId, participant.role);
    });
    if (hostId) roles.set(idOf(hostId), 'host');
    return roles;
  }, [hostId, participants]);
  const isMuted = useMemo(() => {
    const participant = participants.find(
      (item) => idOf(item.user || item.userId) === idOf(user?._id || user?.id)
    );
    const isActiveMute = participant?.isMuted || participant?.muted;
    const until = participant?.mutedUntil ? new Date(participant.mutedUntil).getTime() : null;
    return Boolean(isActiveMute && (until === null || until > Date.now()));
  }, [participants, user?._id, user?.id]);

  const messagesQuery = useInfiniteQuery({
    queryKey: ['messages', roomId],
    queryFn: ({ pageParam }) =>
      chatApi.messages(roomId, { limit: PAGE_SIZE, ...(pageParam ? { before: pageParam } : {}) }),
    initialPageParam: undefined,
    getNextPageParam: (lastPage) => (lastPage?.hasMore ? lastPage.nextCursor : undefined),
    enabled: Boolean(roomId && hasRoomMembership && enabled),
  });
  const refetchMessages = messagesQuery.refetch;
  const messages = useMemo(
    () => (messagesQuery.data?.pages || []).flatMap((page) => page.messages || []).reverse(),
    [messagesQuery.data]
  );
  const pinnedMessage = useMemo(
    () => messages.find((message) => message.isPinned && !message.isDeleted),
    [messages]
  );

  useEffect(() => {
    const socket = getSocket();
    socketRef.current = socket;
    if (!socket) return undefined;
    const clearTimers = typingClearTimers.current;
    const onMessage = (message) => {
      const beforeCount =
        queryClient
          .getQueryData(['messages', roomId])
          ?.pages?.reduce((count, page) => count + (page.messages?.length || 0), 0) || 0;
      appendMessage(queryClient, roomId, message);
      if (!beforeCount) refetchMessages();
    };
    const onDeleted = ({ messageId }) => {
      updateMessage(queryClient, roomId, messageId, (message) => ({
        ...message,
        isDeleted: true,
        content: '[This message was deleted]',
        text: '[This message was deleted]',
      }));
    };
    const onReaction = ({ messageId, reactions }) => {
      if (messageId && reactions) {
        updateMessage(queryClient, roomId, messageId, (message) => ({ ...message, reactions }));
      }
    };
    const onPinned = ({ messageId, isPinned }) => {
      if (!messageId) return;
      queryClient.setQueryData(['messages', roomId], (current) => {
        if (!current?.pages) return current;
        return {
          ...current,
          pages: current.pages.map((page) => ({
            ...page,
            messages: (page.messages || []).map((message) => ({
              ...message,
              isPinned: idOf(message) === idOf(messageId) ? Boolean(isPinned) : message.isPinned,
            })),
          })),
        };
      });
    };
    const onTyping = (event) => {
      const typingUser = event?.user;
      const typingUserId = idOf(typingUser);
      if (!typingUserId || typingUserId === idOf(user?._id || user?.id)) return;
      setTypingUsers((current) => {
        const filtered = current.filter((item) => idOf(item) !== typingUserId);
        return event.isTyping ? [...filtered, typingUser] : filtered;
      });
      const existingTimer = typingClearTimers.current.get(typingUserId);
      if (existingTimer) window.clearTimeout(existingTimer);
      if (event.isTyping) {
        typingClearTimers.current.set(
          typingUserId,
          window.setTimeout(() => {
            setTypingUsers((current) => current.filter((item) => idOf(item) !== typingUserId));
            typingClearTimers.current.delete(typingUserId);
          }, 3000)
        );
      } else {
        typingClearTimers.current.delete(typingUserId);
      }
    };
    socket.on(socketEvents.chatMessage, onMessage);
    socket.on(socketEvents.chatDeleted, onDeleted);
    socket.on(socketEvents.chatReaction, onReaction);
    socket.on(socketEvents.chatPinned, onPinned);
    socket.on(socketEvents.chatTyping, onTyping);
    return () => {
      socket.off(socketEvents.chatMessage, onMessage);
      socket.off(socketEvents.chatDeleted, onDeleted);
      socket.off(socketEvents.chatReaction, onReaction);
      socket.off(socketEvents.chatPinned, onPinned);
      socket.off(socketEvents.chatTyping, onTyping);
      clearTimers.forEach((timer) => window.clearTimeout(timer));
      clearTimers.clear();
      if (typingTimer.current) window.clearTimeout(typingTimer.current);
    };
  }, [refetchMessages, queryClient, roomId, user?._id, user?.id]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    if (pendingScrollHeight.current !== null) {
      scroller.scrollTop += scroller.scrollHeight - pendingScrollHeight.current;
      pendingScrollHeight.current = null;
      previousMessageCount.current = messages.length;
      return;
    }
    if (shouldStickToBottom.current) {
      scroller.scrollTop = scroller.scrollHeight;
      setNewMessages(0);
    } else if (messages.length > previousMessageCount.current) {
      setNewMessages((count) => count + messages.length - previousMessageCount.current);
    }
    previousMessageCount.current = messages.length;
  }, [messages]);

  useEffect(() => {
    if (!rateLimitSeconds) return undefined;
    const timer = window.setInterval(
      () => setRateLimitSeconds((remaining) => Math.max(0, remaining - 1)),
      1000
    );
    return () => window.clearInterval(timer);
  }, [rateLimitSeconds]);

  const sendMutation = useMutation({
    mutationFn: (text) =>
      new Promise((resolve, reject) => {
        const socket = socketRef.current;
        if (!socket?.connected) {
          chatApi.send(roomId, text, replyTo?._id).then(resolve).catch(reject);
          return;
        }
        socket.emit(
          socketEvents.chatSend,
          { roomId, text, ...(replyTo?._id ? { replyTo: replyTo._id } : {}) },
          (response) => {
            if (response?.success === false) {
              reject(new Error(response.message || 'Could not send message.'));
            } else {
              resolve(response?.message ? response : response?.data || response);
            }
          }
        );
      }),
    onSuccess: (result) => {
      const message = result?.message || result?.data?.message;
      if (message) appendMessage(queryClient, roomId, message);
      setChatText('');
      setReplyTo(null);
      setMutedNotice('');
      if (socketRef.current?.connected) {
        socketRef.current.emit(socketEvents.chatTyping, { roomId, isTyping: false });
      }
    },
    onError: (error) => {
      const message = getErrorMessage(error);
      setMutedNotice(/muted/i.test(message) ? 'You are muted in this room.' : '');
      toast.error(message);
    },
  });
  const reactMutation = useMutation({
    mutationFn: ({ messageId, emoji }) => chatApi.react(roomId, messageId, emoji),
    onSuccess: (result, variables) => {
      if (result?.reactions) {
        updateMessage(queryClient, roomId, variables.messageId, (message) => ({
          ...message,
          reactions: result.reactions,
        }));
      }
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const deleteMutation = useMutation({
    mutationFn: (messageId) => chatApi.remove(roomId, messageId),
    onSuccess: (_result, messageId) =>
      updateMessage(queryClient, roomId, messageId, (message) => ({
        ...message,
        isDeleted: true,
        content: '[This message was deleted]',
        text: '[This message was deleted]',
      })),
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const pinMutation = useMutation({
    mutationFn: ({ messageId, isPinned }) => chatApi.pin(roomId, messageId, isPinned),
    onSuccess: (result, variables) => {
      const isPinned = result?.isPinned ?? variables.isPinned;
      queryClient.setQueryData(['messages', roomId], (current) => {
        if (!current?.pages) return current;
        return {
          ...current,
          pages: current.pages.map((page) => ({
            ...page,
            messages: (page.messages || []).map((message) => ({
              ...message,
              isPinned:
                idOf(message) === idOf(variables.messageId) ? Boolean(isPinned) : message.isPinned,
            })),
          })),
        };
      });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const reportMutation = useMutation({
    mutationFn: (messageId) =>
      moderationApi.report(roomId, {
        targetType: 'message',
        targetId: messageId,
        reason: 'Inappropriate chat message',
      }),
    onSuccess: () => toast.success('Message reported to the room moderators.'),
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const emitTyping = useCallback(
    (isTyping) => {
      const socket = socketRef.current;
      if (socket?.connected) socket.emit(socketEvents.chatTyping, { roomId, isTyping });
    },
    [roomId]
  );

  const handleTextChange = (value) => {
    setChatText(value);
    if (!value.trim()) {
      if (typingTimer.current) window.clearTimeout(typingTimer.current);
      emitTyping(false);
      return;
    }
    emitTyping(true);
    if (typingTimer.current) window.clearTimeout(typingTimer.current);
    typingTimer.current = window.setTimeout(() => emitTyping(false), 900);
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const text = chatText.trim();
    if (!text || sendMutation.isPending || isMuted) return;
    const now = Date.now();
    sentAt.current = sentAt.current.filter((timestamp) => now - timestamp < 3000);
    if (sentAt.current.length >= 5) {
      setRateLimitSeconds(Math.ceil((3000 - (now - sentAt.current[0])) / 1000));
      toast.error('Slow down a little — you can send up to 5 messages every 3 seconds.');
      return;
    }
    sentAt.current.push(now);
    sendMutation.mutate(text);
  };

  const handleScroll = () => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    shouldStickToBottom.current =
      scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 72;
    if (shouldStickToBottom.current) setNewMessages(0);
    if (scroller.scrollTop < 56 && messagesQuery.hasNextPage && !messagesQuery.isFetchingNextPage) {
      pendingScrollHeight.current = scroller.scrollHeight;
      messagesQuery.fetchNextPage();
    }
  };

  if (!hasRoomMembership) {
    return (
      <section className="grid min-h-[500px] place-items-center rounded-2xl border border-white/[.07] bg-panel p-6 text-center text-sm text-white/45">
        {connectionStatus === 'error'
          ? 'Room membership is required to view chat.'
          : 'Joining the room…'}
      </section>
    );
  }

  return (
    <section className="flex min-h-[500px] flex-col overflow-hidden rounded-2xl border border-white/[.07] bg-panel">
      <div className="flex items-center justify-between border-b border-white/[.06] px-5 py-4">
        <div className="flex items-center gap-2">
          <MessageCircle size={17} className="text-accent" />
          <div>
            <h2 className="text-sm font-bold">Room chat</h2>
            <p className="text-[11px] text-white/35">Say hi, share the feeling</p>
          </div>
        </div>
        <span className="text-[10px] text-white/35">{messages.length} messages</span>
      </div>
      <div className="flex items-center gap-3 border-b border-white/[.06] px-5 py-3">
        <div className="flex -space-x-2">
          {participants.slice(0, 4).map((item, index) => (
            <Avatar
              key={item.userId || item.user?._id || index}
              src={item.user?.avatar}
              name={item.user?.name}
              size="sm"
              className="h-7 w-7 border-2 border-panel"
            />
          ))}
        </div>
        <span className="text-xs text-white/40">{participants.length} listening together</span>
      </div>
      {pinnedMessage && (
        <button
          type="button"
          onClick={() => {
            const target = document.getElementById(`chat-message-${idOf(pinnedMessage)}`);
            target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
          className="flex items-center gap-2 border-b border-accent/15 bg-accent/[.06] px-4 py-2 text-left text-xs text-accent"
        >
          <Pin size={13} />
          <span className="font-bold">Pinned</span>
          <span className="truncate text-white/65">
            {pinnedMessage.user?.name}: {pinnedMessage.content || pinnedMessage.text}
          </span>
        </button>
      )}
      {!enabled ? (
        <div className="grid min-h-48 flex-1 place-items-center text-center text-sm text-white/45">
          Chat is disabled for this room.
        </div>
      ) : messagesQuery.isPending ? (
        <div className="flex-1 space-y-4 p-5">
          <Skeleton className="h-14" />
          <Skeleton className="ml-8 h-14" />
        </div>
      ) : messagesQuery.isError ? (
        <div className="flex-1 p-5">
          <ErrorState error={messagesQuery.error} retry={messagesQuery.refetch} />
        </div>
      ) : (
        <div className="relative min-h-0 flex-1">
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="absolute inset-0 space-y-4 overflow-y-auto px-4 py-5"
            aria-label="Room messages"
            aria-live="polite"
          >
            {messagesQuery.isFetchingNextPage && (
              <div className="pb-1 text-center text-[10px] text-white/35">
                Loading older messages…
              </div>
            )}
            {messages.length ? (
              messages.map((message) => (
                <div key={idOf(message)} id={`chat-message-${idOf(message)}`}>
                  <MessageBubble
                    message={message}
                    currentUserId={user?._id || user?.id}
                    hostId={hostId}
                    roleByUserId={roleByUserId}
                    canModerate={isModerator}
                    onReply={setReplyTo}
                    onReact={(item, emoji) =>
                      reactMutation.mutate({ messageId: idOf(item), emoji })
                    }
                    onDelete={(item) => deleteMutation.mutate(idOf(item))}
                    onPin={(item) =>
                      pinMutation.mutate({
                        messageId: idOf(item),
                        isPinned: !item.isPinned,
                      })
                    }
                    onReport={(item) => reportMutation.mutate(idOf(item))}
                  />
                </div>
              ))
            ) : (
              <div className="grid h-full min-h-48 place-items-center text-center">
                <div>
                  <div className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-white/[.05] text-white/40">
                    <MessageCircle size={19} />
                  </div>
                  <p className="mt-3 text-sm font-semibold">It’s quiet in here</p>
                  <p className="mt-1 text-xs text-white/35">Be the first to say something.</p>
                </div>
              </div>
            )}
            {typingUsers.length > 0 && (
              <div className="text-[11px] text-white/40" role="status">
                {typingUsers.map((item) => item.name || item.username || 'Listener').join(', ')}{' '}
                {typingUsers.length === 1 ? 'is' : 'are'} typing…
              </div>
            )}
          </div>
          {newMessages > 0 && (
            <button
              type="button"
              onClick={() => {
                shouldStickToBottom.current = true;
                scrollRef.current?.scrollTo({
                  top: scrollRef.current.scrollHeight,
                  behavior: 'smooth',
                });
                setNewMessages(0);
              }}
              className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-accent px-3 py-1.5 text-xs font-bold text-ink shadow-lg"
            >
              {newMessages} new {newMessages === 1 ? 'message' : 'messages'} ↓
            </button>
          )}
        </div>
      )}
      <form onSubmit={handleSubmit} className="relative border-t border-white/[.06] p-4">
        {replyTo && (
          <div className="mb-2 flex items-start gap-2 rounded-lg bg-white/[.04] px-3 py-2 text-xs">
            <Reply size={13} className="mt-0.5 shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate text-white/60">
              Replying to {replyTo.user?.name || 'Listener'}: {replyTo.content || replyTo.text}
            </span>
            <button
              type="button"
              aria-label="Cancel reply"
              onClick={() => setReplyTo(null)}
              className="text-white/40 hover:text-white"
            >
              <X size={14} />
            </button>
          </div>
        )}
        {emojiOpen && (
          <div className="absolute bottom-full left-4 z-20 mb-2 grid grid-cols-6 gap-1 rounded-xl border border-white/10 bg-[#171a1c] p-2 shadow-xl">
            {COMPOSER_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`Insert ${emoji}`}
                onClick={() => {
                  if (chatText.length < MAX_MESSAGE_LENGTH)
                    setChatText((text) => `${text}${emoji}`);
                  setEmojiOpen(false);
                }}
                className="rounded-md p-1.5 text-lg hover:bg-white/10"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
        {!enabled || isMuted ? (
          <p className="mb-2 text-xs text-amber-200/75" role="status">
            {isMuted ? 'You are muted in this room.' : 'Chat is disabled for this room.'}
          </p>
        ) : null}
        {mutedNotice && (
          <p className="mb-2 text-xs text-rose-300" role="alert">
            {mutedNotice}
          </p>
        )}
        {rateLimitSeconds > 0 && (
          <p className="mb-2 text-xs text-amber-200/75" role="status">
            You can send another message in {rateLimitSeconds}s.
          </p>
        )}
        <div className="flex items-center gap-1 rounded-xl border border-white/[.08] bg-black/20 p-1.5 pl-3">
          <textarea
            aria-label="Write a chat message"
            value={chatText}
            onChange={(event) => handleTextChange(event.target.value)}
            maxLength={MAX_MESSAGE_LENGTH}
            disabled={!enabled || isMuted || !hasRoomMembership}
            placeholder={isMuted ? 'You are muted...' : 'Send a message...'}
            rows={1}
            className="max-h-24 min-w-0 flex-1 resize-y bg-transparent py-2 text-sm outline-none placeholder:text-white/30"
          />
          <span
            aria-live="polite"
            className={`hidden text-[10px] tabular-nums sm:block ${
              chatText.length > MAX_MESSAGE_LENGTH - 100 ? 'text-amber-200' : 'text-white/25'
            }`}
          >
            {chatText.length}/{MAX_MESSAGE_LENGTH}
          </span>
          <button
            type="button"
            aria-label="Choose emoji"
            aria-expanded={emojiOpen}
            disabled={!enabled || isMuted}
            onClick={() => setEmojiOpen((open) => !open)}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white/50 hover:bg-white/[.06] hover:text-white disabled:opacity-40"
          >
            <Smile size={17} />
          </button>
          <button
            type="submit"
            aria-label="Send message"
            disabled={
              !chatText.trim() ||
              sendMutation.isPending ||
              !enabled ||
              isMuted ||
              rateLimitSeconds > 0
            }
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent text-ink transition hover:bg-[#d9ff92] disabled:opacity-40"
          >
            <Send size={15} />
          </button>
        </div>
        <div className="mt-2 flex gap-1.5" aria-label="Quick reactions">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`Insert ${emoji}`}
              disabled={!enabled || isMuted || chatText.length >= MAX_MESSAGE_LENGTH}
              onClick={() => setChatText((text) => `${text}${emoji}`)}
              className="rounded-md px-1.5 py-0.5 text-sm opacity-70 hover:bg-white/[.06] hover:opacity-100 disabled:opacity-30"
            >
              {emoji}
            </button>
          ))}
          <span className="ml-auto text-[10px] text-white/25">5 messages per 3 seconds</span>
        </div>
      </form>
    </section>
  );
}
