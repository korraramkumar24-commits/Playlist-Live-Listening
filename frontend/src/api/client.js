import axios from 'axios';
import { getAuthState, useAuthStore } from '../store/authStore';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1',
  headers: { 'Content-Type': 'application/json' },
  timeout: 20000,
});

let refreshRequest;
let isRedirecting = false;

api.interceptors.request.use((config) => {
  const token = getAuthState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const refreshPath = original?.url?.includes('/auth/refresh');
    if (error.response?.status !== 401 || !original || original._retry || refreshPath) {
      return Promise.reject(error);
    }

    const refreshToken = getAuthState().refreshToken;
    if (!refreshToken) {
      clearSession();
      return Promise.reject(error);
    }

    original._retry = true;
    try {
      refreshRequest ??= api.post('/auth/refresh', { refreshToken }).finally(() => {
        refreshRequest = undefined;
      });
      const response = await refreshRequest;
      const payload = response.data?.data || {};
      const nextAccess = payload.accessToken;
      const nextRefresh = payload.refreshToken;
      if (!nextAccess || !nextRefresh) throw new Error('Refresh response was incomplete.');
      useAuthStore.getState().setTokens({ accessToken: nextAccess, refreshToken: nextRefresh });
      original.headers.Authorization = `Bearer ${nextAccess}`;
      return api(original);
    } catch (refreshError) {
      clearSession();
      return Promise.reject(refreshError);
    }
  }
);

export const clearSession = () => {
  useAuthStore.getState().clearSession();
  if (!isRedirecting && !window.location.pathname.startsWith('/auth')) {
    isRedirecting = true;
    window.location.assign('/auth/login');
  }
};

export const unwrap = (response) => response.data?.data ?? response.data;
export const getErrorMessage = (error) =>
  error?.response?.data?.message || error?.message || 'Something went wrong. Please try again.';

export default api;
