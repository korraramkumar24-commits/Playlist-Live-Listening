import api, { unwrap } from './client';

export const musicApi = {
  search: async (params) => unwrap(await api.get('/music/search', { params })),
  track: async (provider, externalId) =>
    unwrap(await api.get(`/music/tracks/${provider}/${encodeURIComponent(externalId)}`)),
  connections: async () => unwrap(await api.get('/music/connections')),
  connectUrl: async (provider) => unwrap(await api.get(`/music/connect/${provider}`)),
  callback: async (provider, params) =>
    unwrap(await api.get(`/music/callback/${provider}`, { params })),
  disconnect: async (provider) => unwrap(await api.delete(`/music/connect/${provider}`)),
};
