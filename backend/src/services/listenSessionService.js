const mongoose = require('mongoose');
const crypto = require('crypto');
const ListenSession = require('../models/ListenSession');
const Room = require('../models/Room');
const RoomParticipant = require('../models/RoomParticipant');
const Track = require('../models/Track');
const ApiError = require('../utils/ApiError');

const MAX_HEARTBEAT_GAP_SECONDS = 90;

const resolveRoom = async (roomId) => {
  const room = String(roomId).startsWith('JAM-')
    ? await Room.findOne({
        $or: [{ code: String(roomId).toUpperCase() }, { inviteCode: String(roomId).toUpperCase() }],
      })
    : mongoose.isValidObjectId(roomId)
      ? await Room.findById(roomId)
      : null;
  if (!room || !room.isActive) throw ApiError.notFound('Active room not found.');
  return room;
};

const heartbeat = async ({ roomId }, user) => {
  const room = await resolveRoom(roomId);
  const participant = await RoomParticipant.exists({
    room: room._id,
    user: user._id,
    isActive: true,
  });
  if (!participant && room.host.toString() !== user._id.toString()) {
    throw ApiError.forbidden('Join the room before recording listening activity.');
  }

  const isPlaying = room.playbackState?.isPlaying;
  const currentTrackId = room.playbackState?.currentTrack?._id || room.playbackState?.currentTrack;
  const track =
    isPlaying && currentTrackId ? await Track.findById(currentTrackId).select('_id') : null;

  const now = new Date();
  const active = await ListenSession.findOne({
    user: user._id,
    room: room._id,
    endedAt: null,
  }).sort({ startedAt: -1 });

  if (!isPlaying || !currentTrackId || !track) {
    if (active) await closeSession(active, now);
    return null;
  }

  if (active && String(active.track || '') !== String(track?._id || '')) {
    await closeSession(active, now);
  }

  const current =
    active && String(active.track || '') === String(track?._id || '')
      ? active
      : await ListenSession.create({
          user: user._id,
          room: room._id,
          track: track?._id || null,
          visitId: active?.visitId || crypto.randomUUID(),
          joinedAt: now,
          startedAt: now,
          lastHeartbeatAt: now,
          endedAt: null,
          durationSec: 0,
          durationSeconds: 0,
          tracksHeardCount: track ? 1 : 0,
        });

  if (current === active) {
    const elapsedSec = Math.min(
      MAX_HEARTBEAT_GAP_SECONDS,
      Math.max(0, Math.floor((now.getTime() - current.lastHeartbeatAt.getTime()) / 1000))
    );
    current.durationSec += elapsedSec;
    current.durationSeconds = current.durationSec;
    current.lastHeartbeatAt = now;
    await current.save();
  }
  return {
    sessionId: current._id,
    roomId: room._id,
    trackId: current.track,
    startedAt: current.startedAt,
    durationSec: current.durationSec,
    heartbeatAt: current.lastHeartbeatAt,
  };
};

const closeSession = async (session, endedAt = new Date()) => {
  if (!session || session.endedAt) return null;
  const elapsedSec = Math.min(
    MAX_HEARTBEAT_GAP_SECONDS,
    Math.max(0, Math.floor((endedAt.getTime() - session.lastHeartbeatAt.getTime()) / 1000))
  );
  session.durationSec += elapsedSec;
  session.durationSeconds = session.durationSec;
  session.leftAt = endedAt;
  session.endedAt = endedAt;
  await session.save();
  return session;
};

const closeActiveSessions = async (userId, roomId, endedAt = new Date()) => {
  const sessions = await ListenSession.find({
    user: userId,
    room: roomId,
    endedAt: null,
  });
  await Promise.all(sessions.map((session) => closeSession(session, endedAt)));
  return sessions.length;
};

module.exports = { heartbeat, closeSession, closeActiveSessions, MAX_HEARTBEAT_GAP_SECONDS };
