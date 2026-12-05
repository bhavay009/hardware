import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

/**
 * The enquiry list — the shop's replacement for a shopping cart.
 *
 * Customers here do not open accounts and do not pay online; they build a list
 * of what they need and send it on WhatsApp for a rate. So the list lives in the
 * browser rather than on the server:
 *
 *   • no login required, which is the whole point
 *   • it survives a refresh and a phone restart (localStorage)
 *   • it works with the API down, because nothing is fetched
 *
 * The old server cart needed `authenticate` on every route, so keeping it would
 * have meant keeping the login wall it exists behind.
 *
 * Prices are stored in paise, as everywhere else, and only for display — the
 * real rate comes back from the shop in the WhatsApp reply.
 */

export interface EnquiryLine {
  variantId: string;
  productName: string;
  productSlug: string;
  variantName: string;
  sku: string;
  unit: string;
  /** Display-only unit label ("BAG", "PIECE"). No price is ever stored — the
   *  site does not publish rates, so there is nothing to cache or go stale. */
  unitLabel: string | null;
  quantity: number;
  /** Customer-entered lines use a generated local id and have no catalogue URL. */
  isCustom?: boolean;
  preferredBrand?: string;
  size?: string;
  notes?: string;
}

interface EnquiryState {
  lines: EnquiryLine[];
  /** Hydration flag — see the note on `skipHydration` below. */
  ready: boolean;

  add: (line: Omit<EnquiryLine, "quantity">, quantity?: number) => void;
  setQuantity: (variantId: string, quantity: number) => void;
  update: (variantId: string, patch: Partial<Pick<EnquiryLine, "unit" | "preferredBrand" | "size" | "notes">>) => void;
  remove: (variantId: string) => void;
  clear: () => void;
  markReady: () => void;
}

export const useEnquiryStore = create<EnquiryState>()(
  persist(
    (set) => ({
      lines: [],
      ready: false,

      add: (line, quantity = 1) =>
        set((state) => {
          const existing = state.lines.find((l) => l.variantId === line.variantId);
          // Adding the same variant twice tops up the quantity rather than
          // creating a duplicate row the customer then has to tidy up.
          if (existing) {
            return {
              lines: state.lines.map((l) =>
                l.variantId === line.variantId ? { ...l, quantity: l.quantity + quantity } : l,
              ),
            };
          }
          return { lines: [...state.lines, { ...line, quantity }] };
        }),

      setQuantity: (variantId, quantity) =>
        set((state) => ({
          // A quantity of zero means "remove", which is what the stepper does
          // when you click past one.
          lines:
            quantity <= 0
              ? state.lines.filter((l) => l.variantId !== variantId)
              : state.lines.map((l) => (l.variantId === variantId ? { ...l, quantity } : l)),
        })),

      update: (variantId, patch) =>
        set((state) => ({
          lines: state.lines.map((line) =>
            line.variantId === variantId ? { ...line, ...patch } : line,
          ),
        })),

      remove: (variantId) =>
        set((state) => ({ lines: state.lines.filter((l) => l.variantId !== variantId) })),

      clear: () => set({ lines: [] }),

      markReady: () => set({ ready: true }),
    }),
    {
      // Version bumped when `sellingPrice` was dropped for `unitLabel`; the old
      // key is simply abandoned, so a returning customer starts a clean list
      // rather than hydrating a shape the code no longer understands.
      name: "shree-luxmi-enquiry-v2",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ lines: state.lines }),
      /**
       * Hydration is deferred to the client on purpose. Reading localStorage
       * during the server render is impossible, so an eagerly-hydrated store
       * makes the server and the first client render disagree — React logs a
       * hydration mismatch and the item count flickers. Components wait for
       * `ready` instead.
       */
      skipHydration: true,
      onRehydrateStorage: () => (state) => {
        state?.markReady();
      },
    },
  ),
);

/**
 * Called once from a client component on mount. `skipHydration` means nothing
 * reads localStorage until this fires, which is what keeps the server and
 * client renders identical.
 */
export function hydrateEnquiryStore(): void {
  void useEnquiryStore.persist.rehydrate();
}

/** Total number of items across all lines, for the header badge. */
export function enquiryItemCount(lines: EnquiryLine[]): number {
  return lines.reduce((sum, l) => sum + l.quantity, 0);
}
