import { useCallback, useEffect, useRef, useState } from 'react';

export const useAudioPlayer = ({ source, isPlaying = false, positionMs = 0 } = {}) => {
  const audioRef = useRef(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [sourceUnavailable, setSourceUnavailable] = useState(false);

  const resume = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !source) return;
    try {
      await audio.play();
      setAutoplayBlocked(false);
      setSourceUnavailable(false);
    } catch (error) {
      if (error.name === 'NotAllowedError') setAutoplayBlocked(true);
      else setSourceUnavailable(true);
    }
  }, [source]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;
    audio.pause();
    audio.src = source || '';
    audio.load();
    setAutoplayBlocked(false);
    setSourceUnavailable(false);
    if (source && isPlaying) {
      audio.play().catch((error) => {
        if (error.name === 'NotAllowedError') setAutoplayBlocked(true);
        else if (error.name !== 'AbortError') setSourceUnavailable(true);
      });
    }
    return () => audio.pause();
  }, [source, isPlaying]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !source || !isPlaying) {
      if (audio && !isPlaying) audio.pause();
      return undefined;
    }
    const correctDrift = () => {
      const targetMs = Math.max(0, Number(positionMs) || 0);
      const driftMs = targetMs - audio.currentTime * 1000;
      if (Math.abs(driftMs) > 300) {
        if (Number.isFinite(audio.duration) && targetMs >= audio.duration * 1000) {
          setSourceUnavailable(true);
          audio.pause();
          return;
        }
        try {
          audio.currentTime = targetMs / 1000;
          audio.playbackRate = 1;
          setSourceUnavailable(false);
        } catch {
          setSourceUnavailable(true);
        }
      } else {
        audio.playbackRate = Math.max(0.95, Math.min(1.05, 1 + driftMs / 4000));
      }
    };
    correctDrift();
    const timer = window.setInterval(correctDrift, 1000);
    return () => window.clearInterval(timer);
  }, [isPlaying, positionMs, source]);

  return { audioRef, autoplayBlocked, sourceUnavailable, resume };
};
