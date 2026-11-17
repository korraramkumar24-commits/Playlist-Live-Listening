const roomService = require('../services/roomService');
const chatService = require('../services/chatService');
const moderationService = require('../services/moderationService');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');

/**
 * Create a new listening party room
 * POST /api/v1/rooms
 */
const createRoom = asyncHandler(async (req, res) => {
  const room = await roomService.createRoom(req.body, req.user._id);
  return ApiResponse.created(res, 'Listening room created successfully', { room });
});

/**
 * List public listening rooms
 * GET /api/v1/rooms
 */
const listRooms = asyncHandler(async (req, res) => {
  const { rooms, meta } = await roomService.listRooms(req.query);
  return ApiResponse.success(res, 'Rooms retrieved successfully', { rooms }, meta);
});

/**
 * Get room details by ID or Code
 * GET /api/v1/rooms/:roomId
 */
const getRoom = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.idOrCode || req.params.id;
  const room = await roomService.getRoomDetails(roomId, req.user._id);
  return ApiResponse.success(res, 'Room details retrieved successfully', { room });
});

/**
 * Update room settings (host only)
 * PUT /api/v1/rooms/:roomId
 */
const updateRoom = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const room = await roomService.updateRoom(roomId, req.body, req.user);
  return ApiResponse.success(res, 'Room settings updated successfully', { room });
});

/**
 * Close room (host or admin)
 * DELETE /api/v1/rooms/:roomId
 */
const closeRoom = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const result = await roomService.closeRoom(roomId, req.user);
  return ApiResponse.success(res, result.message);
});

/**
 * Join room
 * POST /api/v1/rooms/:roomId/join and POST /api/v1/rooms/join
 */
const joinRoom = asyncHandler(async (req, res) => {
  const codeOrId = req.params.roomId || req.params.id || req.body.codeOrId || req.body.inviteCode;
  const { passcode, inviteCode } = req.body;
  const room = await roomService.joinRoom(codeOrId, passcode, req.user, inviteCode);
  return ApiResponse.success(res, 'Joined room successfully', { room });
});

/**
 * Leave room
 * POST /api/v1/rooms/:roomId/leave
 */
const leaveRoom = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const result = await roomService.leaveRoom(roomId, req.user._id);
  return ApiResponse.success(res, result.message);
});

/**
 * Control authoritative playback (play, pause, seek, skip, next, prev)
 * POST /api/v1/rooms/:roomId/playback
 */
const updatePlayback = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const { action } = req.body;
  const result = await roomService.updatePlayback(roomId, action, req.body, req.user);
  return ApiResponse.success(res, `Playback action '${action}' applied successfully`, result);
});

/**
 * Get late-joiner snapshot
 * GET /api/v1/rooms/:roomId/state
 */
const getRoomState = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const state = await roomService.getRoomState(roomId, req.user._id);
  return ApiResponse.success(res, 'Room state snapshot retrieved successfully', state);
});

const getMessages = asyncHandler(async (req, res) => {
  const messages = await chatService.getMessages(req.params.roomId, req.query, req.user);
  return ApiResponse.success(res, 'Chat messages retrieved successfully', messages);
});

const sendMessage = asyncHandler(async (req, res) => {
  const result = await chatService.sendMessage(req.params.roomId, req.body, req.user);
  return ApiResponse.created(res, 'Chat message sent successfully', result);
});

const deleteMessage = asyncHandler(async (req, res) => {
  const result = await chatService.deleteMessage(req.params.roomId, req.params.messageId, req.user);
  return ApiResponse.success(res, 'Chat message deleted successfully', result);
});

const reactToMessage = asyncHandler(async (req, res) => {
  const result = await chatService.reactToMessage(
    req.params.roomId,
    req.params.messageId,
    req.body.emoji,
    req.user
  );
  return ApiResponse.success(res, 'Chat reaction updated successfully', result);
});

const pinMessage = asyncHandler(async (req, res) => {
  const result = await chatService.pinMessage(
    req.params.roomId,
    req.params.messageId,
    req.body.isPinned,
    req.user
  );
  return ApiResponse.success(res, 'Chat message pin updated successfully', result);
});

/**
 * Get room queue ordered by score then addedAt
 * GET /api/v1/rooms/:roomId/queue
 */
const getQueue = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const result = await roomService.getQueue(roomId, req.user, req.query);
  const { meta, ...data } = result;
  return ApiResponse.success(res, 'Queue retrieved successfully', data, meta);
});

/**
 * Add track to room queue
 * POST /api/v1/rooms/:roomId/queue
 */
const addToQueue = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const payload = req.body.trackId ? req.body.trackId : req.body;
  const result = await roomService.addToQueue(roomId, payload, req.user);
  return ApiResponse.created(res, 'Track enqueued successfully', result);
});

const importPlaylistToQueue = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const result = await roomService.importPlaylistToQueue(roomId, req.body.playlistId, req.user);
  return ApiResponse.created(res, 'Playlist tracks imported into the room queue', result);
});

const saveRoomHistoryAsPlaylist = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const playlist = await roomService.saveRoomHistoryAsPlaylist(roomId, req.body, req.user);
  return ApiResponse.created(res, 'Room history saved as a playlist', { playlist });
});

/**
 * Remove track from room queue
 * DELETE /api/v1/rooms/:roomId/queue/:itemId
 */
const removeFromQueue = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const itemId = req.params.itemId || req.params.queueItemId;
  const result = await roomService.removeFromQueue(roomId, itemId, req.user);
  return ApiResponse.success(res, 'Track removed from queue', result);
});

/**
 * Vote / upvote / downvote queue item
 * POST /api/v1/rooms/:roomId/queue/:itemId/vote
 */
const voteQueueItem = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const itemId = req.params.itemId || req.params.queueItemId;
  const { value } = req.body;
  const result = await roomService.voteQueueItem(roomId, itemId, value, req.user);
  const message = result.autoSkipped
    ? 'Track auto-skipped due to downvote threshold'
    : result.hasVoted
      ? 'Vote recorded'
      : 'Vote removed';
  return ApiResponse.success(res, message, result);
});

/**
 * Remove vote on queue item
 * DELETE /api/v1/rooms/:roomId/queue/:itemId/vote
 */
const removeVote = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const itemId = req.params.itemId || req.params.queueItemId;
  const result = await roomService.removeVote(roomId, itemId, req.user);
  return ApiResponse.success(res, 'Vote removed successfully', result);
});

/**
 * Host override reorder, pin or skip queue item
 * PUT /api/v1/rooms/:roomId/queue/reorder
 */
const reorderQueue = asyncHandler(async (req, res) => {
  const roomId = req.params.roomId || req.params.id;
  const result = await roomService.reorderQueue(roomId, req.body, req.user);
  return ApiResponse.success(res, 'Queue reordered successfully', result);
});

/**
 * Vote to skip current track
 * POST /api/v1/rooms/:id/skip-vote
 */
const voteToSkip = asyncHandler(async (req, res) => {
  const result = await roomService.voteToSkip(req.params.id, req.user);
  const msg = result.skipped
    ? 'Skip vote threshold reached! Track skipped.'
    : `Skip vote registered (${result.currentVotes}/${result.requiredVotes})`;
  return ApiResponse.success(res, msg, result);
});

/**
 * Update participant role (host only)
 * PATCH /api/v1/rooms/:id/participants/role
 */
const updateParticipantRole = asyncHandler(async (req, res) => {
  const { targetUserId, newRole } = req.body;
  const participant = await moderationService.updateParticipantRole(
    req.params.roomId || req.params.id,
    targetUserId,
    newRole,
    req.user
  );
  return ApiResponse.success(res, `Participant role updated to ${newRole}`, { participant });
});

/**
 * Transfer room host ownership
 * POST /api/v1/rooms/:id/transfer-host
 */
const transferHost = asyncHandler(async (req, res) => {
  const { newHostId } = req.body;
  const result = await roomService.transferHost(req.params.id, newHostId, req.user);
  return ApiResponse.success(res, result.message, result);
});

module.exports = {
  createRoom,
  listRooms,
  getRoom,
  updateRoom,
  closeRoom,
  joinRoom,
  leaveRoom,
  updatePlayback,
  getRoomState,
  getMessages,
  sendMessage,
  deleteMessage,
  reactToMessage,
  pinMessage,
  getQueue,
  addToQueue,
  importPlaylistToQueue,
  saveRoomHistoryAsPlaylist,
  removeFromQueue,
  voteQueueItem,
  removeVote,
  reorderQueue,
  voteToSkip,
  updateParticipantRole,
  transferHost,
};
