import api, { unwrap } from './client';

export const moderationApi = {
  kick: async (roomId, data) => unwrap(await api.post(`/rooms/${roomId}/moderation/kick`, data)),
  mute: async (roomId, data) => unwrap(await api.post(`/rooms/${roomId}/moderation/mute`, data)),
  ban: async (roomId, data) => unwrap(await api.post(`/rooms/${roomId}/moderation/ban`, data)),
  report: async (roomId, data) => unwrap(await api.post(`/rooms/${roomId}/reports`, data)),
  reports: async (roomId, params = {}) =>
    unwrap(await api.get(`/rooms/${roomId}/reports`, { params })),
  resolveReport: async (roomId, reportId, data) =>
    unwrap(await api.patch(`/rooms/${roomId}/reports/${reportId}`, data)),
};
