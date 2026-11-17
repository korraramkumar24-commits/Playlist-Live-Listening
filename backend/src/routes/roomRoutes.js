const express = require('express');
const roomController = require('../controllers/roomController');
const moderationController = require('../controllers/moderationController');
const { protect, requireRoomRole } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { roomLimiter } = require('../middleware/rateLimiter');
const {
  createRoomValidator,
  updateRoomValidator,
  joinRoomValidator,
  playbackValidator,
  queueValidator,
  importPlaylistValidator,
  saveRoomHistoryValidator,
  queuePaginationValidator,
  voteValidator,
  reorderValidator,
  roleUpdateValidator,
  transferHostValidator,
} = require('../validators/roomValidators');
const {
  kickValidator,
  muteValidator,
  banValidator,
  reportValidator,
  reportListValidator,
  reportResolutionValidator,
  participantRoleValidator,
} = require('../validators/moderationValidators');
const {
  getMessagesValidator,
  sendMessageValidator,
  messageParams,
  reactToMessageValidator,
  pinMessageValidator,
} = require('../validators/chatValidators');

const router = express.Router();
router.use(roomLimiter);

// Public listing
router.get('/', protect, roomController.listRooms);

// Create room
router.post('/', protect, validate(createRoomValidator), roomController.createRoom);

// Join room by code or ID (body or param)
router.post('/join', protect, validate(joinRoomValidator), roomController.joinRoom);
router.post('/:roomId/join', protect, validate(joinRoomValidator), roomController.joinRoom);

// Live chat
router.get(
  '/:roomId/messages',
  protect,
  validate(getMessagesValidator),
  roomController.getMessages
);
router.post(
  '/:roomId/messages',
  protect,
  validate(sendMessageValidator),
  roomController.sendMessage
);
router.delete(
  '/:roomId/messages/:messageId',
  protect,
  validate(messageParams),
  roomController.deleteMessage
);
router.post(
  '/:roomId/messages/:messageId/react',
  protect,
  validate(reactToMessageValidator),
  roomController.reactToMessage
);
router.put(
  '/:roomId/messages/:messageId/pin',
  protect,
  validate(pinMessageValidator),
  roomController.pinMessage
);

// Get late-joiner snapshot
router.get('/:roomId/state', protect, roomController.getRoomState);

// Get specific room details (by ID or code)
router.get('/:roomId', protect, roomController.getRoom);

// Update room settings (host only)
router.put(
  '/:roomId',
  protect,
  validate(updateRoomValidator),
  requireRoomRole('host'),
  roomController.updateRoom
);

// Close room (host or admin)
router.delete('/:roomId', protect, roomController.closeRoom);

// Leave room
router.post('/:roomId/leave', protect, roomController.leaveRoom);

// Authoritative playback control (Host and Co-Host only)
router.post(
  '/:roomId/playback',
  protect,
  validate(playbackValidator),
  requireRoomRole('host', 'co-host'),
  roomController.updatePlayback
);

// --- Phase 3: Collaborative Queue & Voting ---

// 1. GET /rooms/:roomId/queue - ordered by score then addedAt
router.get(
  '/:roomId/queue',
  protect,
  validate(queuePaginationValidator),
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.getQueue
);
router.get(
  '/:id/queue',
  protect,
  validate(queuePaginationValidator),
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.getQueue
);

// 2. POST /rooms/:roomId/queue - add track
router.post(
  '/:roomId/queue',
  protect,
  validate(queueValidator),
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.addToQueue
);
router.post(
  '/:id/queue',
  protect,
  validate(queueValidator),
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.addToQueue
);

router.post(
  '/:roomId/queue/import-playlist',
  protect,
  validate(importPlaylistValidator),
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.importPlaylistToQueue
);
router.post(
  '/:id/queue/import-playlist',
  protect,
  validate(importPlaylistValidator),
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.importPlaylistToQueue
);
router.post(
  '/:roomId/save-as-playlist',
  protect,
  validate(saveRoomHistoryValidator),
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.saveRoomHistoryAsPlaylist
);
router.post(
  '/:id/save-as-playlist',
  protect,
  validate(saveRoomHistoryValidator),
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.saveRoomHistoryAsPlaylist
);

// 6. PUT /rooms/:roomId/queue/reorder - host override reorder / pin / skip (Must precede /:itemId)
router.put(
  '/:roomId/queue/reorder',
  protect,
  validate(reorderValidator),
  requireRoomRole('host', 'co-host'),
  roomController.reorderQueue
);
router.put(
  '/:id/queue/reorder',
  protect,
  validate(reorderValidator),
  requireRoomRole('host', 'co-host'),
  roomController.reorderQueue
);

// 3. DELETE /rooms/:roomId/queue/:itemId - remove track
router.delete(
  '/:roomId/queue/:itemId',
  protect,
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.removeFromQueue
);
router.delete(
  '/:id/queue/:queueItemId',
  protect,
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.removeFromQueue
);

// 4. POST /rooms/:roomId/queue/:itemId/vote - {value: 1|-1}
router.post(
  '/:roomId/queue/:itemId/vote',
  protect,
  validate(voteValidator),
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.voteQueueItem
);
router.post(
  '/:id/queue/:queueItemId/vote',
  protect,
  validate(voteValidator),
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.voteQueueItem
);

// 5. DELETE /rooms/:roomId/queue/:itemId/vote - remove my vote
router.delete(
  '/:roomId/queue/:itemId/vote',
  protect,
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.removeVote
);
router.delete(
  '/:id/queue/:queueItemId/vote',
  protect,
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.removeVote
);

// Vote to skip track
router.post(
  '/:id/skip-vote',
  protect,
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.voteToSkip
);
router.post(
  '/:roomId/skip-vote',
  protect,
  requireRoomRole('host', 'co-host', 'listener'),
  roomController.voteToSkip
);

// Participant roles & host management (Host only)
router.patch(
  '/:id/participants/role',
  protect,
  validate(roleUpdateValidator),
  requireRoomRole('host'),
  roomController.updateParticipantRole
);

router.post(
  '/:id/transfer-host',
  protect,
  validate(transferHostValidator),
  requireRoomRole('host'),
  roomController.transferHost
);

// Phase 8: room moderation and participant reports
router.post(
  '/:roomId/moderation/kick',
  protect,
  validate(kickValidator),
  moderationController.kick
);
router.post(
  '/:roomId/moderation/mute',
  protect,
  validate(muteValidator),
  moderationController.mute
);
router.post('/:roomId/moderation/ban', protect, validate(banValidator), moderationController.ban);
router.post(
  '/:roomId/reports',
  protect,
  validate(reportValidator),
  moderationController.createReport
);
router.get(
  '/:roomId/reports',
  protect,
  validate(reportListValidator),
  moderationController.listReports
);
router.patch(
  '/:roomId/reports/:reportId',
  protect,
  validate(reportResolutionValidator),
  moderationController.resolveReport
);
router.put(
  '/:roomId/participants/:userId/role',
  protect,
  validate(participantRoleValidator),
  moderationController.updateParticipantRole
);

module.exports = router;
