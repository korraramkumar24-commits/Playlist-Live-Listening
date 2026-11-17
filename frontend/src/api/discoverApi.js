import api, { unwrap } from './client';

export const discoverApi = {
  rooms: async (params) => unwrap(await api.get('/discover/rooms', { params })),
  trending: async (params) => unwrap(await api.get('/discover/trending', { params })),
  search: async (params) => unwrap(await api.get('/discover/search', { params })),
  genres: async () => unwrap(await api.get('/discover/genres')),
  recommended: async (params) => unwrap(await api.get('/discover/recommended', { params })),
};
