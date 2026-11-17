import api, { unwrap } from './client';

export const chatApi = {
  messages: async (roomId, params = {}) =>
    unwrap(await api.get(`/rooms/${roomId}/messages`, { params })),
  send: async (roomId, text, replyTo) =>
    unwrap(await api.post(`/rooms/${roomId}/messages`, { text, ...(replyTo ? { replyTo } : {}) })),
  remove: async (roomId, messageId) =>
    unwrap(await api.delete(`/rooms/${roomId}/messages/${messageId}`)),
  react: async (roomId, messageId, emoji) =>
    unwrap(await api.post(`/rooms/${roomId}/messages/${messageId}/react`, { emoji })),
  pin: async (roomId, messageId, isPinned) =>
    unwrap(await api.put(`/rooms/${roomId}/messages/${messageId}/pin`, { isPinned })),
};
