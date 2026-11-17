import api, { unwrap } from './client';

export const playlistApi = {
  list: async (params = {}) => unwrap(await api.get('/playlists', { params })),
  detail: async (id) => unwrap(await api.get(`/playlists/${id}`)),
  create: async (data) => unwrap(await api.post('/playlists', data)),
  update: async (id, data) => unwrap(await api.put(`/playlists/${id}`, data)),
  remove: async (id) => unwrap(await api.delete(`/playlists/${id}`)),
  tracks: async (id, data) => unwrap(await api.patch(`/playlists/${id}/tracks`, data)),
  save: async (id) => unwrap(await api.post(`/playlists/${id}/save`)),
  addCollaborator: async (id, data) =>
    unwrap(await api.post(`/playlists/${id}/collaborators`, data)),
  importToRoomQueue: async (roomId, playlistId) =>
    unwrap(await api.post(`/rooms/${roomId}/queue/import-playlist`, { playlistId })),
  saveRoomHistory: async (roomId, data) =>
    unwrap(await api.post(`/rooms/${roomId}/save-as-playlist`, data)),
};
