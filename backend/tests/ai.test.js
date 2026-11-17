const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const Room = require('../src/models/Room');
const RoomParticipant = require('../src/models/RoomParticipant');
const Track = require('../src/models/Track');
const QueueItem = require('../src/models/QueueItem');
const AiConversation = require('../src/models/AiConversation');
const Report = require('../src/models/Report');
const Playlist = require('../src/models/Playlist');
const gemini = require('../src/services/ai/geminiService');
const musicService = require('../src/services/musicService');
const aiService = require('../src/services/ai/aiService');
const { setupTestDB, createTestUser } = require('./helpers');

setupTestDB();

describe('Phase 12 - Gemini AI integration', () => {
  let host;
  let hostToken;
  let listener;
  let listenerToken;
  let room;
  let currentTrack;

  const setGeminiResponse = (response) => {
    gemini.setClientForTests({
      models: {
        generateContent: jest.fn().mockResolvedValue({
          text: typeof response === 'string' ? response : JSON.stringify(response),
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 8,
            totalTokenCount: 18,
          },
        }),
        generateContentStream: jest.fn().mockImplementation(async function* () {
          yield { text: 'Room ', usageMetadata: { totalTokenCount: 2 } };
          yield { text: 'vibe assistant.' };
        }),
      },
    });
  };

  beforeEach(async () => {
    const hostAuth = await createTestUser({ username: 'ai_host' });
    host = hostAuth.user;
    hostToken = hostAuth.accessToken;
    const listenerAuth = await createTestUser({ username: 'ai_listener' });
    listener = listenerAuth.user;
    listenerToken = listenerAuth.accessToken;
    currentTrack = await Track.create({
      title: 'Dreams',
      artist: 'Fleetwood Mac',
      genre: 'Classic Rock',
      durationMs: 257000,
      uri: 'test:ai:dreams',
    });
    room = await Room.create({
      title: 'AI Test Room',
      description: 'A shared music room',
      genres: ['Classic Rock'],
      tags: ['chill'],
      code: `JAM-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
      host: host._id,
      playbackState: { currentTrack: currentTrack._id, isPlaying: true },
      participants: [
        { user: host._id, role: 'host' },
        { user: listener._id, role: 'listener' },
      ],
    });
    await RoomParticipant.create([
      { room: room._id, user: host._id, role: 'host', isActive: true },
      { room: room._id, user: listener._id, role: 'listener', isActive: true },
    ]);
    setGeminiResponse('A mellow classic-rock set is underway.');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    gemini.setClientForTests(null);
  });

  it('keeps room chat memory per user and supports authenticated SSE streaming', async () => {
    const chat = await request(app)
      .post('/api/v1/ai/chat')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ roomId: room._id.toString(), message: 'What is playing?' });
    expect(chat.status).toBe(200);
    expect(chat.body.data.answer).toContain('classic-rock');
    const conversation = await AiConversation.findOne({ room: room._id, user: listener._id });
    expect(conversation.turns.map((turn) => turn.role)).toEqual(['user', 'model']);

    const stream = await request(app)
      .post('/api/v1/ai/chat/stream')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ roomId: room._id.toString(), message: 'Summarize the room vibe.' });
    expect(stream.status).toBe(200);
    expect(stream.headers['content-type']).toContain('text/event-stream');
    expect(stream.text).toContain('event: token');
    expect(stream.text).toContain('event: done');
    expect(
      (await AiConversation.findOne({ room: room._id, user: listener._id })).turns
    ).toHaveLength(4);

    const otherChat = await request(app)
      .post('/api/v1/ai/chat')
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ roomId: room._id.toString(), message: 'Give me a music fact.' });
    expect(otherChat.status).toBe(200);
    expect(await AiConversation.countDocuments({ room: room._id })).toBe(2);
  });

  it('provides graceful fallbacks when Gemini is unavailable', async () => {
    gemini.setClientForTests(null);
    jest.spyOn(musicService, 'getSearchResults').mockResolvedValue({ results: [] });
    const chat = await request(app)
      .post('/api/v1/ai/chat')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ roomId: room._id.toString(), message: 'Suggest a mood.' });
    expect(chat.status).toBe(200);
    expect(chat.body.data.fallback).toBe(true);

    const recommendations = await request(app)
      .post('/api/v1/ai/recommend-tracks')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ roomId: room._id.toString() });
    expect(recommendations.status).toBe(200);
    expect(recommendations.body.data.fallback).toBe(true);
    expect(recommendations.body.data.recommendations).toHaveLength(3);
  });

  it('enforces the per-user AI request limit', () => {
    const userId = new mongoose.Types.ObjectId();
    for (let index = 0; index < 20; index += 1) aiService.assertRateLimit(userId);
    let rateError;
    try {
      aiService.assertRateLimit(userId);
    } catch (error) {
      rateError = error;
    }
    expect(rateError?.statusCode).toBe(429);
    expect(rateError?.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('recommends tracks from queue context and resolves suggestions through music search', async () => {
    setGeminiResponse({
      recommendations: [
        {
          title: 'Go Your Own Way',
          artist: 'Fleetwood Mac',
          genre: 'Rock',
          reason: 'Similar band',
        },
      ],
    });
    const lookup = jest.spyOn(musicService, 'getSearchResults').mockResolvedValue({
      results: [
        {
          provider: 'itunes',
          externalId: 'go-your-own-way',
          title: 'Go Your Own Way',
          artist: 'Fleetwood Mac',
          uri: 'itunes:track:go-your-own-way',
        },
      ],
    });
    await QueueItem.create({ room: room._id, track: currentTrack._id, addedBy: host._id });

    const response = await request(app)
      .post('/api/v1/ai/recommend-tracks')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ roomId: room._id.toString() });
    expect(response.status).toBe(200);
    expect(response.body.data.recommendations[0].match.externalId).toBe('go-your-own-way');
    expect(lookup).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'Go Your Own Way Fleetwood Mac', type: 'track', limit: 5 })
    );
  });

  it('generates playlists, resolves songs, and optionally saves a playlist', async () => {
    setGeminiResponse({
      name: 'Nineties Road Trip',
      description: 'A nostalgic driving mix.',
      tracks: [{ title: 'Losing My Religion', artist: 'R.E.M.', genre: 'Alternative' }],
    });
    jest.spyOn(musicService, 'getSearchResults').mockResolvedValue({
      results: [
        {
          provider: 'itunes',
          externalId: 'losing-my-religion',
          title: 'Losing My Religion',
          artist: 'R.E.M.',
          uri: 'itunes:track:losing-my-religion',
        },
      ],
    });
    jest.spyOn(musicService, 'getTrack').mockImplementation(async () => {
      const track = await Track.create({
        title: 'Losing My Religion',
        artist: 'R.E.M.',
        genre: 'Alternative',
        durationMs: 268000,
        uri: 'itunes:track:losing-my-religion',
        provider: 'itunes',
        externalId: 'losing-my-religion',
      });
      return { provider: track.provider, externalId: track.externalId };
    });

    const response = await request(app)
      .post('/api/v1/ai/generate-playlist')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ prompt: 'chill 90s road trip', save: true, isPublic: false });
    expect(response.status).toBe(200);
    expect(response.body.data.tracks[0].match.externalId).toBe('losing-my-religion');
    expect(response.body.data.playlist.isAiGenerated).toBe(true);
    expect(response.body.data.playlist.isPublic).toBe(false);
    expect(await Playlist.countDocuments({ owner: listener._id })).toBe(1);
  });

  it('summarizes rooms, describes rooms for the host, and enforces participation/host access', async () => {
    setGeminiResponse({
      title: 'Classic Rock After Hours',
      description: 'Settle in for a relaxed classic-rock listening session.',
      tags: ['classic rock', 'relaxed', 'late night'],
    });
    const summary = await request(app)
      .post(`/api/v1/ai/rooms/${room._id}/summary`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({});
    expect(summary.status).toBe(200);

    const denied = await request(app)
      .post(`/api/v1/ai/rooms/${room._id}/describe`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({});
    expect(denied.status).toBe(403);

    const described = await request(app)
      .post(`/api/v1/ai/rooms/${room._id}/describe`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({});
    expect(described.status).toBe(200);
    expect(described.body.data.title).toBe('Classic Rock After Hours');
    expect((await Room.findById(room._id)).tags).toContain('late night');
  });

  it('flags/hides toxic messages and creates a moderation report', async () => {
    setGeminiResponse({ classification: 'hide', confidence: 0.95, reason: 'targeted threat' });
    const response = await request(app)
      .post(`/api/v1/rooms/${room._id}/messages`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ text: 'I will hurt you after the show.' });
    expect(response.status).toBe(403);
    expect(
      await Report.countDocuments({ room: room._id, reason: 'Automated AI chat moderation' })
    ).toBe(1);

    setGeminiResponse({ classification: 'flag', confidence: 0.7, reason: 'possible harassment' });
    const moderation = await request(app)
      .post('/api/v1/ai/moderate')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ roomId: room._id.toString(), text: 'Check this message.' });
    expect(moderation.status).toBe(200);
    expect(moderation.body.data.classification).toBe('flag');
    expect(await Report.countDocuments({ room: room._id })).toBe(2);
  });
});
