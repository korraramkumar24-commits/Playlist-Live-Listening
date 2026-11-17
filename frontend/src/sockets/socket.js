import { io } from 'socket.io-client';
import { useAuthStore } from '../store/authStore';

let socket;

export const getSocket = () => {
  const token = useAuthStore.getState().accessToken;
  if (!token) return null;
  if (!socket) {
    socket = io(import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000', {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      auth: { token },
    });
  }
  socket.auth = { token };
  return socket;
};

export const disconnectSocket = () => {
  socket?.disconnect();
  socket = null;
};
