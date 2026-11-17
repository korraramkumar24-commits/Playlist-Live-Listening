import api, { unwrap } from './client';

export const authApi = {
  register: async (data) => unwrap(await api.post('/auth/register', data)),
  login: async (data) => unwrap(await api.post('/auth/login', data)),
  logout: async () => unwrap(await api.post('/auth/logout')),
  refresh: async (refreshToken) => unwrap(await api.post('/auth/refresh', { refreshToken })),
  me: async () => unwrap(await api.get('/auth/me')),
  updateProfile: async (data) => unwrap(await api.put('/users/me', data)),
  updatePassword: async (data) => unwrap(await api.put('/users/me/password', data)),
  forgotPassword: async (email) => unwrap(await api.post('/auth/forgot-password', { email })),
  resetPassword: async (token, password) =>
    unwrap(await api.post(`/auth/reset-password/${encodeURIComponent(token)}`, { password })),
  publicProfile: async (id) => unwrap(await api.get(`/users/${id}/public`)),
};
