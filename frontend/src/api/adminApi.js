import api, { unwrap } from './client';

export const adminApi = {
  users: async (params = {}) => unwrap(await api.get('/admin/users', { params })),
  updateUser: async (id, data) => unwrap(await api.patch(`/admin/users/${id}`, data)),
  rooms: async (params = {}) => unwrap(await api.get('/admin/rooms', { params })),
  closeRoom: async (id) => unwrap(await api.delete(`/admin/rooms/${id}`)),
  stats: async () => unwrap(await api.get('/admin/stats')),
  reports: async (params = {}) => unwrap(await api.get('/admin/reports', { params })),
  resolveReport: async (id, data) => unwrap(await api.patch(`/admin/reports/${id}`, data)),
  payouts: async (params = {}) => unwrap(await api.get('/admin/payouts', { params })),
  decidePayout: async (id, data) => unwrap(await api.patch(`/admin/payouts/${id}`, data)),
  auditLogs: async (params = {}) => unwrap(await api.get('/admin/audit-logs', { params })),
};
