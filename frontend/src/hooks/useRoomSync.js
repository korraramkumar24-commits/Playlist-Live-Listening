import { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { roomApi } from '../api/roomApi';
import { getErrorMessage } from '../api/client';
import { useRoomStore } from '../store/roomStore';
import { getClockOffset } from '../utils/clockSync';
import { socketEvents } from '../sockets/events';
import { getSocket } from '../sockets/socket';

const clockSampleCount = 5;
const selectedClockSampleCount = 3;

export function useRoomSync(roomId) {
  const setRoom = useRoomStore((state) => state.setRoom);
  const setState = useRoomStore((state) => state.setState);
  const setConnected = useRoomStore((state) => state.setConnected);
  const setConnectionStatus = useRoomStore((state) => state.setConnectionStatus);
  const setParticipants = useRoomStore((state) => state.setParticipants);
  const setRoomClosed = useRoomStore((state) => state.setRoomClosed);
  const clockOffsetRef = useRef(0);

  useEffect(() => {
    if (!roomId) return undefined;

    const socket = getSocket();
    if (!socket) return undefined;
    let disposed = false;
    let roomReady = false;
    let syncTimer;
    const pendingPings = new Map();

    const requestState = async () => {
      const snapshot = await roomApi.state(roomId);
      if (!disposed) {
        setState({
          ...snapshot,
          roomId,
          playbackState: snapshot.playbackState
            ? { ...snapshot.playbackState, clockOffsetMs: clockOffsetRef.current }
            : snapshot.playbackState,
        });
      }
      return snapshot;
    };

    const joinSocketRoom = () => {
      if (!roomReady || !socket.connected) return;
      const inviteCode =
        useRoomStore.getState().room?.inviteCode || useRoomStore.getState().room?.code;
      socket.emit(socketEvents.join, { roomId, inviteCode }, (response) => {
        if (!response?.success) {
          setConnectionStatus('error');
          toast.error(response?.message || 'Could not join the live room.');
          return;
        }
        if (response.room) setRoom(response.room);
        if (response.state) handleState(response.state);
        socket.emit(socketEvents.requestState, { roomId });
      });
    };

    const collectClockSamples = async () => {
      const samples = await Promise.all(
        Array.from(
          { length: clockSampleCount },
          (_, index) =>
            new Promise((resolve) => {
              const clientTime = Date.now() + index;
              const requestStarted = performance.now();
              const timeout = window.setTimeout(() => {
                pendingPings.delete(clientTime);
                resolve(null);
              }, 4000);
              pendingPings.set(clientTime, {
                requestStarted,
                clientWallTime: clientTime,
                timeout,
                resolve,
              });
              socket.emit(socketEvents.syncPing, { clientTime });
            })
        )
      );
      if (disposed) return;
      const bestSamples = samples
        .filter(Boolean)
        .sort((a, b) => a.rtt - b.rtt)
        .slice(0, selectedClockSampleCount)
        .map((sample) => sample.offset)
        .sort((a, b) => a - b);
      if (bestSamples.length) {
        clockOffsetRef.current = bestSamples[Math.floor(bestSamples.length / 2)];
        const currentPlayback = useRoomStore.getState().state?.playbackState;
        if (currentPlayback) {
          setState({
            playbackState: { ...currentPlayback, clockOffsetMs: clockOffsetRef.current },
          });
        }
      }
    };

    const handlePong = (payload) => {
      const clientTime = Number(payload?.clientTime);
      const entry = pendingPings.get(clientTime);
      if (!entry || !payload?.serverTime) return;
      window.clearTimeout(entry.timeout);
      pendingPings.delete(clientTime);
      const responseReceived = performance.now();
      entry.resolve({
        rtt: responseReceived - entry.requestStarted,
        offset: getClockOffset(
          payload.serverTime,
          entry.clientWallTime,
          entry.clientWallTime + (responseReceived - entry.requestStarted)
        ),
      });
    };
    const handleState = (snapshot) =>
      setState({
        ...snapshot,
        roomId,
        playbackState: snapshot.playbackState
          ? { ...snapshot.playbackState, clockOffsetMs: clockOffsetRef.current }
          : snapshot.playbackState,
      });
    const handlePlayback = (playback) =>
      setState({
        roomId,
        playbackState: {
          ...playback,
          clockOffsetMs: clockOffsetRef.current,
        },
        currentTrack: playback.currentTrack,
      });
    const handleJoined = (event) => {
      const participant = event?.user
        ? { ...event.user, user: event.user, role: event.role }
        : event?.participant;
      if (participant) {
        setParticipants((items) => {
          const id = String(participant.user?._id || participant._id || participant.userId);
          return items.some((item) => String(item.user?._id || item._id || item.userId) === id)
            ? items
            : [...items, participant];
        });
      }
      if (Number.isFinite(event?.participantCount)) {
        setRoom({ ...useRoomStore.getState().room, liveParticipantCount: event.participantCount });
      }
    };
    const handleLeft = ({ userId, participantCount }) => {
      setParticipants((items) =>
        items.filter((item) => String(item.user?._id || item._id || item.userId) !== String(userId))
      );
      if (Number.isFinite(participantCount)) {
        setRoom({ ...useRoomStore.getState().room, liveParticipantCount: participantCount });
      }
    };
    const handleClosed = () => setRoomClosed(true);
    const handleDisconnect = () => {
      setConnected(false);
      setConnectionStatus('connecting');
    };
    const handleConnectError = () => {
      setConnected(false);
      setConnectionStatus('error');
    };
    const handleConnect = async () => {
      setConnected(true);
      setConnectionStatus('connected');
      if (!roomReady) return;
      joinSocketRoom();
      void collectClockSamples();
      try {
        await requestState();
      } catch (error) {
        toast.error(getErrorMessage(error));
      }
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on(socketEvents.state, handleState);
    socket.on(socketEvents.playback, handlePlayback);
    socket.on(socketEvents.participantJoined, handleJoined);
    socket.on(socketEvents.participantLeft, handleLeft);
    socket.on(socketEvents.closed, handleClosed);
    socket.on(socketEvents.syncPong, handlePong);

    const onBeforeUnload = () => {
      socket.emit(socketEvents.leave, { roomId });
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    const bootstrap = async () => {
      setConnectionStatus('connecting');
      try {
        const knownRoom = useRoomStore.getState().room;
        const existingRole = knownRoom?.userRoomRole;
        const isAlreadyParticipant = ['host', 'co-host', 'listener'].includes(existingRole);
        const joined =
          knownRoom?.isPrivate && isAlreadyParticipant
            ? { room: knownRoom }
            : await roomApi.join(roomId, {
                inviteCode: knownRoom?.inviteCode || knownRoom?.code,
              });
        if (disposed) return;
        const joinedRoom = joined?.room || joined;
        if (joinedRoom) {
          setRoom(joinedRoom);
          if (Array.isArray(joinedRoom.participants)) setParticipants(joinedRoom.participants);
        }
        await requestState();
        if (disposed) return;
        roomReady = true;
        if (socket.connected) {
          setConnected(true);
          setConnectionStatus('connected');
          joinSocketRoom();
          await collectClockSamples();
        } else {
          socket.connect();
        }
        syncTimer = window.setInterval(() => {
          if (socket.connected) collectClockSamples();
        }, 30000);
      } catch (error) {
        if (!disposed) {
          setConnectionStatus('error');
          toast.error(getErrorMessage(error));
        }
      }
    };

    bootstrap();
    return () => {
      disposed = true;
      window.clearInterval(syncTimer);
      for (const { timeout, resolve } of pendingPings.values()) {
        window.clearTimeout(timeout);
        resolve(null);
      }
      pendingPings.clear();
      window.removeEventListener('beforeunload', onBeforeUnload);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.off(socketEvents.state, handleState);
      socket.off(socketEvents.playback, handlePlayback);
      socket.off(socketEvents.participantJoined, handleJoined);
      socket.off(socketEvents.participantLeft, handleLeft);
      socket.off(socketEvents.closed, handleClosed);
      socket.off(socketEvents.syncPong, handlePong);
      if (socket.connected) socket.emit(socketEvents.leave, { roomId });
    };
  }, [
    roomId,
    setConnected,
    setParticipants,
    setRoom,
    setRoomClosed,
    setState,
    setConnectionStatus,
  ]);
}
