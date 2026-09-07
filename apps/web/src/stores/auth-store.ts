"use client";

import { create } from "zustand";

/**
 * Auth state.
 *
 * The access token is held **in memory only** — deliberately not persisted.
 * On reload it is gone, and the app silently re-mints one from the httpOnly
 * refresh cookie. That costs one request per page load and removes the entire
 * class of XSS token-theft bugs that localStorage invites.
 */

export interface SessionUser {
  id: string;
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
}

export interface SessionMembership {
  id: string;
  tenantId: string;
  role: string;
  permissions: string[];
}

interface AuthState {
  accessToken: string | null;
  user: SessionUser | null;
  membership: SessionMembership | null;
  /** False until the initial silent refresh resolves — gates redirects. */
  isReady: boolean;

  setSession: (s: { accessToken: string; user: SessionUser; membership: SessionMembership }) => void;
  setAccessToken: (token: string | null) => void;
  setReady: (ready: boolean) => void;
  clear: () => void;
  can: (permission: string) => boolean;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: null,
  user: null,
  membership: null,
  isReady: false,

  setSession: ({ accessToken, user, membership }) =>
    set({ accessToken, user, membership, isReady: true }),

  setAccessToken: (accessToken) => set({ accessToken }),
  setReady: (isReady) => set({ isReady }),
  clear: () => set({ accessToken: null, user: null, membership: null, isReady: true }),

  // Permission checks in the UI are for *affordance* only — hiding a button the
  // user cannot use. The API re-checks every request; never treat this as security.
  can: (permission) => get().membership?.permissions.includes(permission) ?? false,
}));

export const useIsAuthenticated = () => useAuthStore((s) => s.accessToken !== null);
