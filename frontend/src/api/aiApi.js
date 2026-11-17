import api, { unwrap } from './client';

export const aiApi = {
  chat: async (data) => unwrap(await api.post('/ai/chat', data)),
  recommendTracks: async (roomId) => unwrap(await api.post('/ai/recommend-tracks', { roomId })),
  generatePlaylist: async (data) => unwrap(await api.post('/ai/generate-playlist', data)),
  summarizeRoom: async (roomId) => unwrap(await api.post(`/ai/rooms/${roomId}/summary`)),
  moderate: async (data) => unwrap(await api.post('/ai/moderate', data)),
  describeRoom: async (roomId) => unwrap(await api.post(`/ai/rooms/${roomId}/describe`)),
};
