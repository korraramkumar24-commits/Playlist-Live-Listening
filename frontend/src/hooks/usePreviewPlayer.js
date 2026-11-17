import { useEffect, useState } from 'react';
import { subscribeToPreview, togglePreview } from '../utils/previewPlayer';

export function usePreviewPlayer() {
  const [state, setState] = useState({ trackId: null, isPlaying: false });
  useEffect(() => subscribeToPreview(setState), []);
  return { ...state, toggle: togglePreview };
}
