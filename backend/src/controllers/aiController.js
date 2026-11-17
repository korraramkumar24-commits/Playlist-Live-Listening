const aiService = require('../services/ai/aiService');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');

const chat = asyncHandler(async (req, res) => {
  const result = await aiService.chat(req.body, req.user);
  return ApiResponse.success(res, 'AI response generated', result);
});

const chatStream = asyncHandler(async (req, res) => {
  res.status(200);
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  try {
    for await (const item of aiService.streamChat(req.body, req.user)) {
      if (res.writableEnded || res.destroyed) break;
      res.write(`event: ${item.event}\ndata: ${JSON.stringify(item.data)}\n\n`);
    }
  } catch (error) {
    if (!res.writableEnded && !res.destroyed) {
      res.write(`event: error\ndata: ${JSON.stringify({ message: error.message })}\n\n`);
    }
  } finally {
    if (!res.writableEnded && !res.destroyed) res.end();
  }
});

const recommendTracks = asyncHandler(async (req, res) => {
  const result = await aiService.recommendTracks(req.body, req.user);
  return ApiResponse.success(res, 'Track recommendations generated', result);
});

const generatePlaylist = asyncHandler(async (req, res) => {
  const result = await aiService.generatePlaylist(req.body, req.user);
  return ApiResponse.success(res, 'AI playlist generated', result);
});

const summarizeRoom = asyncHandler(async (req, res) => {
  const result = await aiService.summarizeRoom({ roomId: req.params.roomId }, req.user);
  return ApiResponse.success(res, 'Room summary generated', result);
});

const moderate = asyncHandler(async (req, res) => {
  const result = await aiService.moderate(req.body, req.user);
  return ApiResponse.success(res, 'Message moderation completed', result);
});

const describeRoom = asyncHandler(async (req, res) => {
  const result = await aiService.describeRoom({ roomId: req.params.roomId }, req.user);
  return ApiResponse.success(res, 'Room description generated', result);
});

module.exports = {
  chat,
  chatStream,
  recommendTracks,
  generatePlaylist,
  summarizeRoom,
  moderate,
  describeRoom,
};
