const mongoose = require('mongoose');
const Room = require('../../models/Room');
const RoomParticipant = require('../../models/RoomParticipant');
const QueueItem = require('../../models/QueueItem');
const Track = require('../../models/Track');
const ChatMessage = require('../../models/ChatMessage');
const AiConversation = require('../../models/AiConversation');
const Playlist = require('../../models/Playlist');
const Report = require('../../models/Report');
const musicService = require('../musicService');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const gemini = require('./geminiService');
const chatPrompt = require('./prompts/chat');
const recommendationsPrompt = require('./prompts/recommendations');
const playlistPrompt = require('./prompts/playlist');
const summaryPrompt = require('./prompts/summary');
const moderationPrompt = require('./prompts/moderation');
const roomDescriptionPrompt = require('./prompts/roomDescription');

const AI_WINDOW_MS = 60 * 60 * 1000;
const AI_MAX_REQUESTS = 20;
const CHAT_MEMORY_TURNS = 20;
const MAX_CHAT_CONTEXT_MESSAGES = 50;
const userAiRequests = new Map();
let moderationFilterRegistered = false;

const assertRateLimit = (userId, bucket = 'api', limit = AI_MAX_REQUESTS) => {
  const key = `${bucket}:${userId.toString()}`;
  const now = Date.now();
  const recent = (userAiRequests.get(key) || []).filter((time) => now - time < AI_WINDOW_MS);
  if (recent.length >= limit) {
    const retryAfterSeconds = Math.ceil((AI_WINDOW_MS - (now - recent[0])) / 1000);
    const error = ApiError.tooManyRequests('AI request limit reached. Please try again later.');
    error.retryAfterSeconds = retryAfterSeconds;
    throw error;
  }
  recent.push(now);
  userAiRequests.set(key, recent);
  if (userAiRequests.size > 10000) {
    for (const [user, timestamps] of userAiRequests) {
      if (timestamps.every((time) => now - time >= AI_WINDOW_MS)) userAiRequests.delete(user);
    }
  }
};

const loadRoom = async (roomId, user) => {
  if (!mongoose.isValidObjectId(roomId))
    throw ApiError.badRequest('roomId must be a valid room ID.');
  const room = await Room.findById(roomId)
    .populate('host', 'name username')
    .populate('playbackState.currentTrack', 'title artist album genre durationMs');
  if (!room || !room.isActive) throw ApiError.notFound('Active room not found.');
  const isHost = room.host?._id.equals(user._id) || room.host?.equals?.(user._id);
  const participant = await RoomParticipant.exists({
    room: room._id,
    user: user._id,
    isActive: true,
  });
  if (!isHost && !participant && user.role !== 'admin') {
    throw ApiError.forbidden('Join the room before using its AI assistant.');
  }
  return room;
};

const roomContext = async (room) => {
  const [queue, recentHistory, recentMessages] = await Promise.all([
    QueueItem.find({ room: room._id, status: { $in: ['queued', 'playing'] } })
      .sort({ status: 1, isPinned: -1, score: -1, createdAt: 1 })
      .limit(12)
      .populate('track', 'title artist genre')
      .lean(),
    Track.find({
      _id: {
        $in: (room.history || [])
          .slice(-10)
          .map((item) => item.track?._id || item.track)
          .filter(Boolean),
      },
    })
      .select('title artist genre')
      .lean(),
    ChatMessage.find({ room: room._id, type: 'user', isDeleted: false })
      .sort({ createdAt: -1 })
      .limit(MAX_CHAT_CONTEXT_MESSAGES)
      .select('content createdAt user')
      .populate('user', 'username')
      .lean(),
  ]);
  return {
    room: {
      title: room.title,
      description: room.description,
      genres: room.genres,
      tags: room.tags,
    },
    playback: {
      isPlaying: room.playbackState?.isPlaying || false,
      currentTrack: room.playbackState?.currentTrack || null,
    },
    queue: queue.map((item) => item.track).filter(Boolean),
    recentHistory,
    recentChat: recentMessages.reverse().map((message) => ({
      username: message.user?.username || 'listener',
      text: message.content,
    })),
  };
};

const getConversation = async (userId, roomId) => {
  let conversation = await AiConversation.findOne({ user: userId, room: roomId });
  if (!conversation) {
    try {
      conversation = await AiConversation.create({ user: userId, room: roomId, turns: [] });
    } catch (error) {
      if (error.code !== 11000) throw error;
      conversation = await AiConversation.findOne({ user: userId, room: roomId });
      if (!conversation) throw error;
    }
  }
  return conversation;
};

const saveChatTurns = async (conversation, userText, answer) => {
  conversation.turns.push(
    { role: 'user', content: userText, timestamp: new Date() },
    { role: 'model', content: answer, timestamp: new Date() }
  );
  conversation.turns = conversation.turns.slice(-CHAT_MEMORY_TURNS);
  conversation.model = gemini.modelName;
  await conversation.save();
};

const buildChatPrompt = (message, context, turns) => {
  const history = turns.map((turn) => `${turn.role}: ${JSON.stringify(turn.content)}`).join('\n');
  return `${chatPrompt.user({ message, context })}\nCONVERSATION_HISTORY_JSON=${JSON.stringify(history)}`;
};

const chat = async ({ roomId, message }, user) => {
  assertRateLimit(user._id);
  const room = await loadRoom(roomId, user);
  const [context, conversation] = await Promise.all([
    roomContext(room),
    getConversation(user._id, room._id),
  ]);
  let answer;
  let fallback = false;
  try {
    answer = await gemini.generate({
      operation: 'chat',
      systemInstruction: chatPrompt.system,
      prompt: buildChatPrompt(message, context, conversation.turns.slice(-10)),
    });
  } catch (error) {
    logger.warn(`AI chat fallback used: ${error.message}`);
    fallback = true;
    answer = 'Your music assistant is temporarily unavailable. Please try again shortly.';
  }
  await saveChatTurns(conversation, message, answer);
  return { answer, conversationId: conversation._id, model: conversation.model, fallback };
};

async function* streamChat({ roomId, message }, user) {
  assertRateLimit(user._id);
  const room = await loadRoom(roomId, user);
  const [context, conversation] = await Promise.all([
    roomContext(room),
    getConversation(user._id, room._id),
  ]);
  let answer = '';
  let fallback = false;
  try {
    for await (const chunk of gemini.stream({
      operation: 'chat-stream',
      systemInstruction: chatPrompt.system,
      prompt: buildChatPrompt(message, context, conversation.turns.slice(-10)),
    })) {
      answer += chunk;
      yield { event: 'token', data: chunk };
    }
    if (!answer.trim()) throw new Error('Gemini returned an empty stream.');
  } catch (error) {
    logger.warn(`AI chat stream fallback used: ${error.message}`);
    fallback = true;
    answer = 'Your music assistant is temporarily unavailable. Please try again shortly.';
    yield { event: 'fallback', data: answer };
  }
  await saveChatTurns(conversation, message, answer);
  yield { event: 'done', data: { conversationId: conversation._id.toString(), fallback } };
}

const recommendationFallback = (genres = []) => {
  const genre = genres[0] || 'indie pop';
  return [
    {
      title: 'Midnight City',
      artist: 'M83',
      genre,
      reason: 'A melodic choice to keep the room moving.',
    },
    {
      title: 'Electric Feel',
      artist: 'MGMT',
      genre,
      reason: 'A familiar groove that fits a collaborative queue.',
    },
    {
      title: 'Young Folks',
      artist: 'Peter Bjorn and John',
      genre,
      reason: 'A light, recognizable transition for the current vibe.',
    },
  ];
};

const resolveMusicMatches = async (recommendations) =>
  Promise.all(
    recommendations.map(async (recommendation) => {
      try {
        const results = await musicService.getSearchResults({
          q: `${recommendation.title} ${recommendation.artist}`,
          type: 'track',
          limit: 5,
        });
        const tracks = results.results || [];
        const exact =
          tracks.find(
            (track) =>
              track.title?.toLowerCase() === recommendation.title.toLowerCase() &&
              track.artist?.toLowerCase().includes(recommendation.artist.toLowerCase())
          ) || tracks[0];
        return { ...recommendation, match: exact || null };
      } catch (error) {
        logger.warn(`Music lookup failed for AI suggestion: ${error.message}`);
        return { ...recommendation, match: null };
      }
    })
  );

const recommendTracks = async ({ roomId }, user) => {
  assertRateLimit(user._id);
  const room = await loadRoom(roomId, user);
  const context = await roomContext(room);
  let recommendations;
  let fallback = false;
  try {
    const result = await gemini.generateJson({
      operation: 'recommend-tracks',
      systemInstruction: recommendationsPrompt.system,
      prompt: recommendationsPrompt.user(context),
    });
    recommendations = result?.recommendations;
    if (!Array.isArray(recommendations) || recommendations.length === 0) {
      throw new Error('Gemini recommendations did not match the expected shape.');
    }
    recommendations = recommendations
      .slice(0, 5)
      .filter((item) => item && typeof item.title === 'string' && typeof item.artist === 'string');
  } catch (error) {
    logger.warn(`AI track recommendation fallback used: ${error.message}`);
    fallback = true;
    recommendations = recommendationFallback(room.genres);
  }
  return { recommendations: await resolveMusicMatches(recommendations), fallback };
};

const playlistFallback = (prompt) => {
  const tracks = [
    { title: 'Dreams', artist: 'Fleetwood Mac', genre: 'Classic Rock' },
    { title: 'Go Your Own Way', artist: 'Fleetwood Mac', genre: 'Classic Rock' },
    { title: 'Losing My Religion', artist: 'R.E.M.', genre: 'Alternative' },
    { title: 'Wonderwall', artist: 'Oasis', genre: 'Britpop' },
    { title: 'Bitter Sweet Symphony', artist: 'The Verve', genre: 'Alternative' },
    { title: 'No Rain', artist: 'Blind Melon', genre: 'Alternative Rock' },
    { title: 'Under the Bridge', artist: 'Red Hot Chili Peppers', genre: 'Alternative Rock' },
    { title: 'Kiss from a Rose', artist: 'Seal', genre: 'Pop' },
  ];
  return {
    name: 'Road Trip Mix',
    description: `A familiar, easygoing mix inspired by: ${prompt.slice(0, 120)}`,
    tracks,
  };
};

const generatePlaylist = async ({ prompt, save = false, isPublic = false }, user) => {
  assertRateLimit(user._id);
  let generated;
  let fallback = false;
  try {
    generated = await gemini.generateJson({
      operation: 'generate-playlist',
      systemInstruction: playlistPrompt.system,
      prompt: playlistPrompt.user(prompt),
    });
    if (
      typeof generated.name !== 'string' ||
      typeof generated.description !== 'string' ||
      !Array.isArray(generated.tracks)
    ) {
      throw new Error('Gemini playlist did not match the expected shape.');
    }
    generated.tracks = generated.tracks
      .filter((track) => typeof track.title === 'string' && typeof track.artist === 'string')
      .slice(0, 15);
    if (!generated.tracks.length) throw new Error('Gemini returned no usable tracks.');
  } catch (error) {
    logger.warn(`AI playlist fallback used: ${error.message}`);
    fallback = true;
    generated = playlistFallback(prompt);
  }

  const resolved = await resolveMusicMatches(
    generated.tracks.map((track) => ({ ...track, reason: '' }))
  );
  let playlist = null;
  if (save) {
    const tracks = [];
    for (const entry of resolved) {
      if (!entry.match?.externalId) continue;
      try {
        const track = await musicService.getTrack(entry.match.provider, entry.match.externalId);
        const cached = await Track.findOne({
          provider: track.provider,
          externalId: track.externalId,
        });
        if (cached) tracks.push(cached._id);
      } catch (error) {
        logger.warn(`Could not cache generated playlist track: ${error.message}`);
      }
    }
    playlist = await Playlist.create({
      name: generated.name.slice(0, 100),
      description: generated.description.slice(0, 500),
      owner: user._id,
      isPublic,
      tracks: tracks.map((track, order) => ({ track, addedBy: user._id, order })),
      isAiGenerated: true,
      aiPrompt: prompt,
      tags: ['AI-Curated'],
    });
    await playlist.populate('tracks.track');
  }

  return {
    name: generated.name,
    description: generated.description,
    tracks: resolved,
    playlist,
    fallback,
  };
};

const summarizeRoom = async ({ roomId }, user) => {
  assertRateLimit(user._id);
  const room = await loadRoom(roomId, user);
  const context = await roomContext(room);
  try {
    const summary = await gemini.generate({
      operation: 'room-summary',
      systemInstruction: summaryPrompt.system,
      prompt: summaryPrompt.user(context),
    });
    return { summary, fallback: false };
  } catch (error) {
    logger.warn(`AI room summary fallback used: ${error.message}`);
    return {
      summary:
        'A session summary is temporarily unavailable. Review the recent room chat and listening history.',
      fallback: true,
    };
  }
};

const classifyMessage = async (text) => {
  let verdict;
  try {
    verdict = await gemini.generateJson({
      operation: 'chat-moderation',
      systemInstruction: moderationPrompt.system,
      prompt: moderationPrompt.user(text),
    });
  } catch (error) {
    logger.warn(`AI moderation fallback used: ${error.message}`);
    return {
      classification: 'allow',
      confidence: 0,
      reason: 'Moderation service unavailable',
      fallback: true,
    };
  }
  if (!verdict || !['allow', 'flag', 'hide'].includes(verdict.classification)) {
    return {
      classification: 'allow',
      confidence: 0,
      reason: 'Invalid moderation response',
      fallback: true,
    };
  }
  return {
    classification: verdict.classification,
    confidence: Math.min(1, Math.max(0, Number(verdict.confidence) || 0)),
    reason: String(verdict.reason || '').slice(0, 200),
    fallback: false,
  };
};

const moderateMessage = async ({ text, room, user }) => {
  assertRateLimit(user._id, 'moderation', 60);
  const verdict = await classifyMessage(text);
  if (verdict.classification === 'allow' || verdict.fallback) return { text };
  await Report.create({
    reporter: null,
    reportedUser: user._id,
    room: room._id,
    targetType: 'user',
    targetId: user._id,
    reason: 'Automated AI chat moderation',
    details: `${verdict.classification}: ${verdict.reason || 'Potentially harmful chat'}. Excerpt: ${text.slice(0, 500)}`,
    description: `Automated moderation classification (confidence ${verdict.confidence.toFixed(2)}).`,
  });
  if (verdict.classification === 'hide' && verdict.confidence >= 0.8) {
    throw ApiError.forbidden('Your message was hidden by the room safety filter.');
  }
  return { text };
};

const moderate = async ({ roomId, text }, user) => {
  assertRateLimit(user._id);
  const room = await loadRoom(roomId, user);
  const verdict = await classifyMessage(text);
  if (verdict.classification !== 'allow' && !verdict.fallback) {
    await Report.create({
      reporter: null,
      reportedUser: user._id,
      room: room._id,
      targetType: 'user',
      targetId: user._id,
      reason: 'AI moderation review',
      details: `${verdict.classification}: ${verdict.reason}. Excerpt: ${text.slice(0, 500)}`,
      description: `Automated moderation classification (confidence ${verdict.confidence.toFixed(2)}).`,
    });
  }
  return { ...verdict, hidden: verdict.classification === 'hide' && verdict.confidence >= 0.8 };
};

const registerChatModerationFilter = () => {
  if (moderationFilterRegistered) return;
  require('../chatService').registerBeforeSendFilter(moderateMessage);
  moderationFilterRegistered = true;
};

const describeRoom = async ({ roomId }, user) => {
  assertRateLimit(user._id);
  const room = await loadRoom(roomId, user);
  const hostId = room.host?._id || room.host;
  if (hostId?.toString() !== user._id.toString() && user.role !== 'admin') {
    throw ApiError.forbidden('Only the room host or an admin can generate room metadata.');
  }
  const context = {
    title: room.title,
    description: room.description,
    genres: room.genres,
    tags: room.tags,
    currentTrack: room.playbackState?.currentTrack,
  };
  let suggestion;
  let fallback = false;
  try {
    suggestion = await gemini.generateJson({
      operation: 'room-description',
      systemInstruction: roomDescriptionPrompt.system,
      prompt: roomDescriptionPrompt.user(context),
    });
    if (
      typeof suggestion.title !== 'string' ||
      typeof suggestion.description !== 'string' ||
      !Array.isArray(suggestion.tags)
    ) {
      throw new Error('Gemini room metadata did not match the expected shape.');
    }
  } catch (error) {
    logger.warn(`AI room description fallback used: ${error.message}`);
    fallback = true;
    suggestion = {
      title: room.title || 'Live Listening Party',
      description:
        room.description ||
        `Join this listening party featuring ${(room.genres || []).join(', ') || 'great music'}.`,
      tags: [...new Set([...(room.genres || []), ...(room.tags || [])])].slice(0, 8),
    };
  }
  const title = suggestion.title.trim().slice(0, 80);
  const description = suggestion.description.trim().slice(0, 300);
  let tags = suggestion.tags
    .filter((tag) => typeof tag === 'string')
    .map((tag) => tag.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 8);
  if (!tags.length) tags = ['Listening party'];
  if (title && description) {
    room.title = title;
    room.description = description;
    room.tags = tags;
    await room.save();
  }
  return {
    roomId: room._id,
    title: room.title,
    description: room.description,
    tags: room.tags,
    fallback,
  };
};

module.exports = {
  chat,
  streamChat,
  recommendTracks,
  generatePlaylist,
  summarizeRoom,
  moderateMessage,
  moderate,
  registerChatModerationFilter,
  describeRoom,
  assertRateLimit,
};
