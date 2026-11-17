import api, { unwrap } from './client';

export const analyticsApi = {
  me: async (range = '30d') => unwrap(await api.get('/analytics/me', { params: { range } })),
  room: async (roomId) => unwrap(await api.get(`/analytics/rooms/${roomId}`)),
  topRooms: async (params = {}) => unwrap(await api.get('/analytics/top-rooms', { params })),
  topTracks: async (params = {}) => unwrap(await api.get('/analytics/top-tracks', { params })),
  heartbeat: async (data) => unwrap(await api.post('/analytics/sessions/heartbeat', data)),
};
