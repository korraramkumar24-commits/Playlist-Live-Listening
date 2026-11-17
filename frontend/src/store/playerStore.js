import { create } from 'zustand';

export const usePlayerStore = create((set) => ({
  preview: null,
  previewPlaying: false,
  setPreview: (preview) => set({ preview }),
  setPreviewPlaying: (previewPlaying) => set({ previewPlaying }),
}));
