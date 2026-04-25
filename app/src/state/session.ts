/**
 * Session store — who's signed in (handle only; no real auth).
 * The handle doubles as the caller/callee ID for Supabase signaling later.
 */
import { create } from 'zustand';

type SessionState = {
  handle: string | null;
  signIn: (handle: string) => void;
  signOut: () => void;
};

export const useSession = create<SessionState>(set => ({
  handle: null,
  signIn: handle => set({ handle: handle.trim() }),
  signOut: () => set({ handle: null }),
}));
