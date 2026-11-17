import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export const useAuthStore = create(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      hydrated: false,
      bootstrapped: false,
      setSession: ({ user, accessToken, refreshToken }) =>
        set((current) => ({
          user: user ?? current.user,
          accessToken,
          refreshToken,
          isAuthenticated: Boolean(accessToken),
        })),
      setTokens: ({ accessToken, refreshToken }) =>
        set((current) => ({
          accessToken,
          refreshToken,
          isAuthenticated: Boolean(accessToken),
          user: current.user,
        })),
      setUser: (user) => set({ user }),
      clearSession: () =>
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          isAuthenticated: false,
        }),
      setHydrated: () => set({ hydrated: true }),
      setBootstrapped: (bootstrapped = true) => set({ bootstrapped }),
    }),
    {
      name: 'sidestage-auth',
      storage: createJSONStorage(() => localStorage),
      partialize: ({ user, refreshToken }) => ({ user, refreshToken }),
      merge: (persisted, current) => ({
        ...current,
        ...(persisted || {}),
        accessToken: null,
        isAuthenticated: false,
      }),
      onRehydrateStorage: () => (state) => state?.setHydrated(),
    }
  )
);

export const getAuthState = () => useAuthStore.getState();
