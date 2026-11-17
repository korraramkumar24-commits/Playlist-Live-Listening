import api, { unwrap } from './client';

export const queueApi = {
  list: async (roomId) => unwrap(await api.get(`/rooms/${roomId}/queue`)),
  add: async (roomId, data) => unwrap(await api.post(`/rooms/${roomId}/queue`, data)),
  remove: async (roomId, itemId) => unwrap(await api.delete(`/rooms/${roomId}/queue/${itemId}`)),
  vote: async (roomId, itemId, value) =>
    unwrap(await api.post(`/rooms/${roomId}/queue/${itemId}/vote`, { value })),
  removeVote: async (roomId, itemId) =>
    unwrap(await api.delete(`/rooms/${roomId}/queue/${itemId}/vote`)),
  reorder: async (roomId, data) => unwrap(await api.put(`/rooms/${roomId}/queue/reorder`, data)),
  importPlaylist: async (roomId, playlistId) =>
    unwrap(await api.post(`/rooms/${roomId}/queue/import-playlist`, { playlistId })),
};
