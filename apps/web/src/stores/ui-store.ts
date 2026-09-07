"use client";

import { create } from "zustand";

/** Ephemeral UI state only. Anything the server owns belongs in TanStack Query. */
interface UiState {
  cartOpen: boolean;
  mobileFiltersOpen: boolean;
  searchOpen: boolean;
  setCartOpen: (open: boolean) => void;
  setMobileFiltersOpen: (open: boolean) => void;
  setSearchOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  cartOpen: false,
  mobileFiltersOpen: false,
  searchOpen: false,
  setCartOpen: (cartOpen) => set({ cartOpen }),
  setMobileFiltersOpen: (mobileFiltersOpen) => set({ mobileFiltersOpen }),
  setSearchOpen: (searchOpen) => set({ searchOpen }),
}));
