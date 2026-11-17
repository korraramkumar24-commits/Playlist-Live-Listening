export const estimatePositionMs = (playback = {}, now = Date.now(), trackDuration = 0) => {
  const position = Number(playback.positionMs || 0);
  if (!playback.isPlaying) return position;
  const anchor = Number(playback.serverTime || playback.startedAtServerTime || now);
  const elapsed = Math.max(0, now + Number(playback.clockOffsetMs || 0) - anchor);
  const current = position + elapsed * Number(playback.playbackRate || 1);
  return trackDuration > 0 ? Math.min(current, trackDuration) : current;
};

export const getClockOffset = (serverTime, requestStarted, responseReceived) => {
  if (!serverTime) return 0;
  const midpoint = requestStarted + (responseReceived - requestStarted) / 2;
  return serverTime - midpoint;
};
