import api, { unwrap } from './client';

export const roomApi = {
  list: async (params = {}) => unwrap(await api.get('/discover/rooms', { params })),
  trending: async (params = {}) => unwrap(await api.get('/discover/trending', { params })),
  detail: async (id) => unwrap(await api.get(`/rooms/${encodeURIComponent(id)}`)),
  state: async (id) => unwrap(await api.get(`/rooms/${encodeURIComponent(id)}/state`)),
  create: async (data) => unwrap(await api.post('/rooms', data)),
  update: async (id, data) => unwrap(await api.put(`/rooms/${id}`, data)),
  close: async (id) => unwrap(await api.delete(`/rooms/${id}`)),
  join: async (id, data = {}) =>
    unwrap(
      await api.post(`/rooms/${encodeURIComponent(id)}/join`, {
        codeOrId: id,
        ...data,
      })
    ),
  joinByCode: async (inviteCode) =>
    unwrap(await api.post('/discover/join-by-code', { inviteCode })),
  leave: async (id) => unwrap(await api.post(`/rooms/${id}/leave`)),
  playback: async (id, data) => unwrap(await api.post(`/rooms/${id}/playback`, data)),
};
