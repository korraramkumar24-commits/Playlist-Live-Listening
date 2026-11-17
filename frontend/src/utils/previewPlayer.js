let audio;
let activeTrackId = null;
const listeners = new Set();

const publish = () => {
  const state = { trackId: activeTrackId, isPlaying: Boolean(audio && !audio.paused) };
  listeners.forEach((listener) => listener(state));
};

const getAudio = () => {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = 'none';
  audio.addEventListener('play', publish);
  audio.addEventListener('pause', publish);
  audio.addEventListener('ended', () => {
    activeTrackId = null;
    publish();
  });
  audio.addEventListener('error', () => {
    activeTrackId = null;
    publish();
  });
  return audio;
};

export const subscribeToPreview = (listener) => {
  listeners.add(listener);
  listener({ trackId: activeTrackId, isPlaying: Boolean(audio && !audio.paused) });
  return () => listeners.delete(listener);
};

export const togglePreview = async (trackId, url) => {
  const player = getAudio();
  if (!url) throw new Error('No preview is available for this result.');
  if (activeTrackId === trackId && !player.paused) {
    player.pause();
    return;
  }
  if (activeTrackId !== trackId || player.src !== new URL(url, window.location.href).href) {
    player.pause();
    player.src = url;
    player.currentTime = 0;
    activeTrackId = trackId;
  }
  try {
    await player.play();
  } catch (error) {
    activeTrackId = null;
    publish();
    throw error;
  }
};

export const stopPreview = () => {
  if (!audio) return;
  audio.pause();
  activeTrackId = null;
  audio.removeAttribute('src');
  audio.load();
  publish();
};
