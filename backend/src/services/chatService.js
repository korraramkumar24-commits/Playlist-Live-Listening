const mongoose = require('mongoose');
const ChatMessage = require('../models/ChatMessage');
const Room = require('../models/Room');
const RoomParticipant = require('../models/RoomParticipant');
const Ban = require('../models/Ban');
const ApiError = require('../utils/ApiError');
const { safeBroadcastToRoom } = require('./roomService');

// In-memory sliding window rate limiter: max 5 messages per 3 seconds per user
const userRateLimits = new Map();
const RATE_LIMIT_WINDOW_MS = 3000;
const RATE_LIMIT_MAX_MESSAGES = 5;

// Pluggable beforeSend filters list
const beforeSendFilters = [];

// Built-in profanity dictionary
const PROFANITY_LIST = [
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'dick',
  'pussy',
  'whore',
  'slut',
  'nigger',
  'faggot',
];

/**
 * Register an external filter hook (e.g. Gemini AI moderation in Phase 11)
 * @param {Function} filterFn - async ({ text, room, user }) => { text: string }
 */
const registerBeforeSendFilter = (filterFn) => {
  if (typeof filterFn === 'function') {
    beforeSendFilters.push(filterFn);
  }
};

/**
 * Built-in Profanity Filter (censors profane words with asterisks)
 */
const profanityFilter = async ({ text }) => {
  let filtered = text;
  for (const word of PROFANITY_LIST) {
    const regex = new RegExp(`\\b${word}\\b`, 'gi');
    if (regex.test(filtered)) {
      filtered = filtered.replace(regex, (match) => {
        return match[0] + '*'.repeat(Math.max(1, match.length - 1));
      });
    }
  }
  return { text: filtered };
};

// Register the default profanity filter
registerBeforeSendFilter(profanityFilter);

/**
 * Pluggable beforeSend pipeline:
 * 1. Trim whitespace
 * 2. Strip HTML tags
 * 3. Validate length
 * 4. Execute registered beforeSend hooks (profanity list, AI moderation, etc.)
 */
const executeBeforeSend = async (rawText, context) => {
  if (typeof rawText !== 'string') {
    throw ApiError.badRequest('Message text must be a string.');
  }

  // 1. Trim and 2. Strip HTML tags
  let sanitized = rawText
    .replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<[^>]*>?/gm, '')
    .trim();

  // 3. Length checks
  if (sanitized.length === 0) {
    throw ApiError.badRequest('Message content cannot be empty.');
  }
  if (sanitized.length > 1000) {
    throw ApiError.badRequest('Message cannot exceed 1000 characters.');
  }

  // 4. Run pluggable filter chain
  for (const filter of beforeSendFilters) {
    const result = await filter({ text: sanitized, ...context });
    if (result && typeof result.text === 'string') {
      sanitized = result.text;
    }
  }

  return sanitized;
};

/**
 * Enforce per-user message rate limits
 */
const checkRateLimit = (userId) => {
  const userIdStr = userId.toString();
  const now = Date.now();
  const timestamps = userRateLimits.get(userIdStr) || [];

  // Filter timestamps within the active sliding window
  const recent = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);

  if (recent.length >= RATE_LIMIT_MAX_MESSAGES) {
    throw ApiError.tooManyRequests(
      'You are sending messages too quickly. Please wait a moment before sending another message.'
    );
  }

  recent.push(now);
  userRateLimits.set(userIdStr, recent);
  if (userRateLimits.size > 10000) {
    for (const [key, values] of userRateLimits) {
      if (!values.some((timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS)) {
        userRateLimits.delete(key);
      }
    }
  }
};

/**
 * Verify user can chat in this room (chatEnabled, mute status, ban status)
 */
const verifyRoomParticipant = async (room, user) => {
  const participant = await RoomParticipant.findOne({
    room: room._id,
    user: user._id,
    isActive: true,
  });
  const isHost = room.host.toString() === user._id.toString();
  const embedded = room.participants?.find((item) => item.user.toString() === user._id.toString());

  if (!isHost && !participant && !embedded) {
    throw ApiError.forbidden('You must be an active participant in this room.');
  }
  return { participant, embedded, isHost };
};

const assertNotBanned = async (room, user) => {
  if (user.status === 'banned') {
    throw ApiError.forbidden('Your account is banned from sending messages.');
  }

  const banFilter = {
    user: user._id,
    isActive: true,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
  };
  const isBannedInRoom = await Ban.findOne({
    ...banFilter,
    room: room._id,
    scope: 'room',
  });
  const isGloballyBanned = await Ban.findOne({
    ...banFilter,
    scope: 'global',
  });
  if (isBannedInRoom || isGloballyBanned) {
    throw ApiError.forbidden('You are banned from participating in this room.');
  }
};

const verifyChatPermissions = async (room, user, { requireChatEnabled = true } = {}) => {
  if (requireChatEnabled && (room.chatEnabled === false || room.settings?.chatEnabled === false)) {
    throw ApiError.forbidden('Chat is currently disabled in this room.');
  }

  await assertNotBanned(room, user);
  const { participant, embedded } = await verifyRoomParticipant(room, user);
  const isPersistentlyMuted =
    participant?.isMuted &&
    (!participant.mutedUntil || participant.mutedUntil.getTime() > Date.now());
  const isEmbeddedMuted =
    embedded?.isMuted &&
    (!embedded.mutedUntil || new Date(embedded.mutedUntil).getTime() > Date.now());
  if (isPersistentlyMuted || isEmbeddedMuted) {
    throw ApiError.forbidden('You have been muted in this room by a host.');
  }

  return participant;
};

/**
 * Retrieve room messages with cursor pagination
 * GET /rooms/:roomId/messages?before=<id>&limit=<n>
 *
 * @param {string} roomId
 * @param {object} options - { before, limit }
 * @param {object} user - Authenticated caller
 */
const getMessages = async (roomId, options = {}, user) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  await verifyRoomParticipant(room, user);
  await assertNotBanned(room, user);

  if (options.before && !mongoose.Types.ObjectId.isValid(options.before)) {
    throw ApiError.badRequest('before must be a valid message ID.');
  }

  const limit = Math.min(Math.max(parseInt(options.limit, 10) || 50, 1), 100);
  const messageQuery = { room: room._id };

  if (options.before) {
    messageQuery._id = { $lt: new mongoose.Types.ObjectId(options.before) };
  }

  const rawMessages = await ChatMessage.find(messageQuery)
    .sort({ _id: -1 })
    .limit(limit)
    .populate('user', 'name username avatar')
    .populate({
      path: 'replyTo',
      select: 'content text user isDeleted createdAt',
      populate: { path: 'user', select: 'name username avatar' },
    })
    .populate('reactions.users', 'name username avatar');

  // Format soft-deleted messages
  const messages = rawMessages.map((msg) => {
    const obj = msg.toObject();
    if (obj.isDeleted) {
      obj.content = '[This message was deleted]';
      obj.text = '[This message was deleted]';
    } else {
      obj.text = obj.text || obj.content;
    }
    return obj;
  });

  const nextCursor = rawMessages.length > 0 ? rawMessages[rawMessages.length - 1]._id : null;
  const hasMore = rawMessages.length === limit;

  return {
    messages,
    nextCursor,
    hasMore,
    totalReturned: messages.length,
  };
};

/**
 * Send a new live chat message
 * POST /rooms/:roomId/messages
 *
 * @param {string} roomId
 * @param {object} payload - { text, content, replyTo }
 * @param {object} user - Authenticated caller
 */
const sendMessage = async (roomId, payload, user) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  // 1. Verify permissions (chatEnabled, mute, ban)
  await verifyChatPermissions(room, user);

  // 3. Apply beforeSend filter pipeline
  const incomingText = payload.text || payload.content;
  const sanitizedText = await executeBeforeSend(incomingText, { room, user });

  // 4. Verify replyTo if provided
  let replyToId = null;
  if (payload.replyTo) {
    if (!mongoose.Types.ObjectId.isValid(payload.replyTo)) {
      throw ApiError.badRequest('Invalid replyTo message ID.');
    }
    const parentMsg = await ChatMessage.findOne({ _id: payload.replyTo, room: room._id });
    if (!parentMsg) {
      throw ApiError.notFound('Parent message to replyTo was not found in this room.');
    }
    replyToId = parentMsg._id;
  }

  // Count only complete, authorized messages against the shared REST/socket throttle.
  checkRateLimit(user._id);

  // 5. Persist ChatMessage document
  const chatMessage = await ChatMessage.create({
    room: room._id,
    user: user._id,
    content: sanitizedText,
    text: sanitizedText,
    replyTo: replyToId,
    type: 'user',
  });

  // 6. Push to embedded room.chatMessages (keep last 100)
  room.chatMessages.push({
    _id: chatMessage._id,
    user: user._id,
    content: sanitizedText,
    type: 'user',
    createdAt: chatMessage.createdAt,
  });

  if (room.chatMessages.length > 100) {
    room.chatMessages = room.chatMessages.slice(-100);
  }
  await room.save();

  const populated = await ChatMessage.findById(chatMessage._id)
    .populate('user', 'name username avatar')
    .populate({
      path: 'replyTo',
      select: 'content text user isDeleted createdAt',
      populate: { path: 'user', select: 'name username avatar' },
    });

  const broadcastMsg = populated.toObject();
  broadcastMsg.text = broadcastMsg.text || broadcastMsg.content;

  // 7. Sockets emitted from service layer
  safeBroadcastToRoom(room, 'chat:message', broadcastMsg);
  safeBroadcastToRoom(room, 'chat:new_message', broadcastMsg);

  return { message: broadcastMsg };
};

/**
 * Soft delete a chat message
 * DELETE /rooms/:roomId/messages/:messageId
 *
 * @param {string} roomId
 * @param {string} messageId
 * @param {object} user - Authenticated caller
 */
const deleteMessage = async (roomId, messageId, user) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  const message = await ChatMessage.findOne({ _id: messageId, room: room._id });
  if (!message) {
    throw ApiError.notFound('Message not found in this room.');
  }

  const userIdStr = user._id.toString();
  const isAuthor = message.user && message.user.toString() === userIdStr;
  const isHost = room.host.toString() === userIdStr;
  const isAdmin = user.role === 'admin';

  if (!isAuthor && !isHost && !isAdmin) {
    throw ApiError.forbidden('You do not have permission to delete this message.');
  }

  // Soft delete
  message.isDeleted = true;
  message.deletedAt = new Date();
  message.deletedBy = user._id;
  message.content = '[This message was deleted]';
  message.text = '[This message was deleted]';
  await message.save();

  // Also soft delete in embedded room.chatMessages if present
  const embeddedMsg = room.chatMessages.id(messageId);
  if (embeddedMsg) {
    embeddedMsg.content = '[This message was deleted]';
    embeddedMsg.text = '[This message was deleted]';
    await room.save();
  }

  // Socket: chat:deleted emitted from service
  safeBroadcastToRoom(room, 'chat:deleted', {
    messageId: message._id,
    roomId: room._id,
    deletedBy: user._id,
  });

  return { messageId: message._id };
};

/**
 * Toggle emoji reaction on message
 * POST /rooms/:roomId/messages/:messageId/react
 *
 * @param {string} roomId
 * @param {string} messageId
 * @param {string} emoji
 * @param {object} user - Authenticated caller
 */
const reactToMessage = async (roomId, messageId, emoji, user) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  if (!emoji || typeof emoji !== 'string' || !emoji.trim()) {
    throw ApiError.badRequest('A valid emoji string is required.');
  }

  const trimmedEmoji = emoji.trim();
  await verifyChatPermissions(room, user);
  if (trimmedEmoji.length > 16 || /[\u0000-\u001f<>]/u.test(trimmedEmoji)) {
    throw ApiError.badRequest('Emoji must be a valid emoji of at most 16 characters.');
  }
  const message = await ChatMessage.findOne({ _id: messageId, room: room._id });
  if (!message) {
    throw ApiError.notFound('Message not found in this room.');
  }

  if (message.isDeleted) {
    throw ApiError.badRequest('Cannot react to a deleted message.');
  }

  const userIdStr = user._id.toString();
  let existingReaction = message.reactions.find((r) => r.emoji === trimmedEmoji);
  let hasReacted = false;

  if (existingReaction) {
    const userIdx = existingReaction.users.findIndex((u) => u.toString() === userIdStr);
    if (userIdx > -1) {
      // Toggle off
      existingReaction.users.splice(userIdx, 1);
      existingReaction.count = existingReaction.users.length;
      hasReacted = false;

      if (existingReaction.count === 0) {
        message.reactions = message.reactions.filter((r) => r.emoji !== trimmedEmoji);
      }
    } else {
      // Toggle on (add user to this emoji)
      existingReaction.users.push(user._id);
      existingReaction.count = existingReaction.users.length;
      hasReacted = true;
    }
  } else {
    // New emoji reaction
    message.reactions.push({
      emoji: trimmedEmoji,
      users: [user._id],
      count: 1,
    });
    hasReacted = true;
  }

  await message.save();

  // Socket: chat:reaction emitted from service
  safeBroadcastToRoom(room, 'chat:reaction', {
    messageId: message._id,
    roomId: room._id,
    emoji: trimmedEmoji,
    userId: user._id,
    hasReacted,
    reactions: message.reactions,
  });

  return {
    messageId: message._id,
    emoji: trimmedEmoji,
    hasReacted,
    reactions: message.reactions,
  };
};

/**
 * Pin or unpin message (Host / Co-Host only)
 * PUT /rooms/:roomId/messages/:messageId/pin
 *
 * @param {string} roomId
 * @param {string} messageId
 * @param {boolean} [isPinned]
 * @param {object} user - Authenticated caller
 */
const pinMessage = async (roomId, messageId, isPinned, user) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  const userIdStr = user._id.toString();
  await assertNotBanned(room, user);
  const isHost = room.host.toString() === userIdStr;
  let isCoHost = false;
  if (!isHost) {
    const participant = await RoomParticipant.findOne({
      room: room._id,
      user: user._id,
      isActive: true,
    });
    isCoHost = participant && participant.role === 'co-host';
  }

  if (!isHost && !isCoHost) {
    throw ApiError.forbidden('Only the room host or a co-host can pin messages.');
  }

  const message = await ChatMessage.findOne({ _id: messageId, room: room._id });
  if (!message) {
    throw ApiError.notFound('Message not found in this room.');
  }

  if (message.isDeleted) {
    throw ApiError.badRequest('Cannot pin a deleted message.');
  }

  const targetPin = isPinned !== undefined ? Boolean(isPinned) : !message.isPinned;
  message.isPinned = targetPin;
  message.pinnedAt = targetPin ? new Date() : null;
  message.pinnedBy = targetPin ? user._id : null;
  await message.save();

  // Socket: chat:pinned emitted from service
  safeBroadcastToRoom(room, 'chat:pinned', {
    messageId: message._id,
    roomId: room._id,
    isPinned: message.isPinned,
    pinnedBy: user._id,
  });

  return {
    messageId: message._id,
    isPinned: message.isPinned,
  };
};

const broadcastTyping = async (roomId, user, isTyping) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);
  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }
  await verifyChatPermissions(room, user);
  const payload = {
    roomId: room._id,
    user: { _id: user._id, name: user.name, username: user.username },
    isTyping: Boolean(isTyping),
    timestamp: Date.now(),
  };
  safeBroadcastToRoom(room, 'chat:typing', payload);
  return payload;
};

module.exports = {
  getMessages,
  sendMessage,
  deleteMessage,
  reactToMessage,
  pinMessage,
  registerBeforeSendFilter,
  executeBeforeSend,
  checkRateLimit,
  verifyChatPermissions,
  broadcastTyping,
};
