const Room = require('../models/Room');
const chatService = require('../services/chatService');
const geminiService = require('../services/geminiService');
const syncEngine = require('../services/syncEngine');
const logger = require('../utils/logger');

/**
 * Handle live room chat, animated reactions, and AI DJ voiceover broadcasts
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const registerChatHandlers = (io, socket) => {
  const resolveJoinedRoom = async (data) => {
    const identifier = data?.roomId || data?.roomCode || data?.code || socket.activeRoomId;
    if (!identifier) return null;
    const strId = String(identifier);
    const query = strId.includes('JAM-')
      ? { $or: [{ code: strId.toUpperCase() }, { inviteCode: strId.toUpperCase() }] }
      : { _id: strId };
    const room = await Room.findOne(query);
    if (!room || !room.isActive || !syncEngine.isSocketPresent(socket, room._id)) return null;
    return room;
  };

  const handleChatSend = async (data, callback) => {
    try {
      const room = await resolveJoinedRoom(data);
      if (!room) {
        if (callback) {
          callback({
            success: false,
            statusCode: 403,
            message: 'Join an active room before sending chat messages.',
          });
        }
        return;
      }

      const result = await chatService.sendMessage(room._id, data, socket.user);
      if (callback) callback({ success: true, ...result });
    } catch (err) {
      logger.warn(`chat:send error: ${err.message}`);
      if (callback) callback({ success: false, message: err.message });
    }
  };

  socket.on('chat:send', handleChatSend);
  socket.on('chat:message', handleChatSend);

  socket.on('chat:typing', async (data, callback) => {
    try {
      const room = await resolveJoinedRoom(data);
      if (!room) {
        if (callback) {
          callback({
            success: false,
            statusCode: 403,
            message: 'Join an active room before sending typing status.',
          });
        }
        return;
      }
      const result = await chatService.broadcastTyping(
        room._id,
        socket.user,
        data?.isTyping !== false
      );
      if (callback) callback({ success: true, data: result });
    } catch (err) {
      if (callback) callback({ success: false, message: err.message });
    }
  });

  socket.on('chat:react', async (data, callback) => {
    try {
      const room = await resolveJoinedRoom(data);
      if (!room) {
        if (callback) {
          callback({ success: false, statusCode: 403, message: 'Join the room before reacting.' });
        }
        return;
      }
      const result = await chatService.reactToMessage(
        room._id,
        data?.messageId,
        data?.emoji,
        socket.user
      );
      if (callback) callback({ success: true, ...result });
    } catch (err) {
      if (callback) callback({ success: false, message: err.message });
    }
  });

  /**
   * Send real-time emoji reactions (Spotify Jam animated floating reaction)
   * data: { roomCode, emoji }
   */
  socket.on('reaction:send', async (data) => {
    try {
      const room = await resolveJoinedRoom(data);
      if (!room || typeof data?.emoji !== 'string' || data.emoji.trim().length > 16) return;
      await chatService.verifyChatPermissions(room, socket.user);
      io.to(`room:${room._id}`).emit('reaction:broadcast', {
        emoji: data.emoji.trim(),
        user: {
          _id: socket.user._id,
          name: socket.user.name,
          avatar: socket.user.avatar,
        },
        timestamp: Date.now(),
      });
    } catch (err) {
      logger.warn(`reaction:send error: ${err.message}`);
    }
  });

  /**
   * Manually trigger Gemini AI DJ radio commentary
   * data: { roomCode }
   */
  socket.on('dj:trigger_commentary', async (data, callback) => {
    try {
      const room = await resolveJoinedRoom(data);
      if (!room) {
        if (callback) callback({ success: false, message: 'Join an active room first.' });
        return;
      }
      await chatService.verifyChatPermissions(room, socket.user);
      await room.populate('playbackState.currentTrack');
      await room.populate('queue.track');

      const nextTrack = room.queue[0]?.track || null;
      const commentary = await geminiService.getAiDjCommentary({
        currentTrack: room.playbackState.currentTrack,
        nextTrack,
        roomMood: 'celebration',
        participantCount: room.participants.length,
      });

      const djMessage = {
        user: room.host,
        content: commentary,
        type: 'dj',
        createdAt: new Date(),
      };

      room.chatMessages.push(djMessage);
      await room.save();

      const broadcastDjMsg = {
        _id: room.chatMessages[room.chatMessages.length - 1]._id,
        user: {
          _id: 'ai-dj',
          name: 'Gemini AI DJ 🎧',
          avatar: 'https://images.unsplash.com/photo-1516280440614-37939bbacd81?w=150',
        },
        content: commentary,
        type: 'dj',
        createdAt: djMessage.createdAt,
      };

      io.to(room.code).emit('chat:message', broadcastDjMsg);
      io.to(room.code).emit('chat:new_message', broadcastDjMsg);
      io.to(room.code).emit('dj:speech', { text: commentary, timestamp: Date.now() });

      if (callback) callback({ success: true, commentary });
    } catch (err) {
      logger.warn(`dj:trigger_commentary error: ${err.message}`);
      if (callback) callback({ success: false, message: err.message });
    }
  });
};

module.exports = registerChatHandlers;
