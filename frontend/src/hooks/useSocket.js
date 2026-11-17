import { useEffect } from 'react';
import { getSocket } from '../sockets/socket';

export const useSocket = (eventMap = {}) => {
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return undefined;
    for (const [event, handler] of Object.entries(eventMap)) socket.on(event, handler);
    if (!socket.connected) socket.connect();
    return () => {
      for (const [event, handler] of Object.entries(eventMap)) socket.off(event, handler);
    };
  }, [eventMap]);
};
