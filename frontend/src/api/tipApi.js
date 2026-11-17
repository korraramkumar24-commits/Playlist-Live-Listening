import api, { unwrap } from './client';

export const tipApi = {
  createOrder: async (roomId, data) => unwrap(await api.post(`/rooms/${roomId}/tips/order`, data)),
  verify: async (data) => unwrap(await api.post('/tips/verify', data)),
  history: async (params = {}) => unwrap(await api.get('/tips/history', { params })),
  earnings: async () => unwrap(await api.get('/creators/earnings')),
  payouts: async (params = {}) => unwrap(await api.get('/creators/payouts', { params })),
  requestPayout: async (amount) => unwrap(await api.post('/creators/payouts', { amount })),
};
