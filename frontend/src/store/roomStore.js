import { create } from 'zustand';

export const useRoomStore = create((set) => ({
  room: null,
  state: null,
  connected: false,
  connectionStatus: 'disconnected',
  roomClosed: false,
  participants: [],
  setRoom: (room) =>
    set((current) => {
      const previousId = current.room?._id || current.room?.id;
      const nextId = room?._id || room?.id;
      return previousId && nextId && previousId !== nextId
        ? { room, state: null, participants: [], roomClosed: false }
        : { room };
    }),
  setState: (state) =>
    set((current) => ({
      state: { ...current.state, ...state },
      room: state.room ? { ...current.room, ...state.room } : current.room,
    })),
  setConnected: (connected) => set({ connected }),
  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
  setRoomClosed: (roomClosed) => set({ roomClosed }),
  setParticipants: (participants) =>
    set((state) => ({
      participants:
        typeof participants === 'function' ? participants(state.participants) : participants,
    })),
  clearRoom: () =>
    set({
      room: null,
      state: null,
      connected: false,
      connectionStatus: 'disconnected',
      roomClosed: false,
      participants: [],
    }),
}));
