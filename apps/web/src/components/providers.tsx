"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { ApiError } from "@/lib/api-error";
import { api, configureApiClient } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { hydrateEnquiryStore } from "@/stores/enquiry-store";
import type { AuthResponse } from "@/lib/types";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // 60s of staleness is right for a catalogue: it stops a tab switch from
        // refetching everything, while stock and price still refresh often
        // enough to be trustworthy.
        staleTime: 60_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          // Retrying a 401/403/404/422 just wastes a round trip and delays the
          // error the user needs to see.
          if (error instanceof ApiError && !error.isRetryable) return false;
          return failureCount < 2;
        },
      },
      mutations: {
        // Mutations are never retried automatically. "Place order" is not
        // idempotent from the user's point of view, and a silent retry after a
        // timeout can duplicate an order.
        retry: false,
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

function getQueryClient() {
  // On the server, always a fresh client so requests never share cache across
  // users. In the browser, a singleton that survives Suspense re-renders.
  if (typeof window === "undefined") return makeQueryClient();
  browserQueryClient ??= makeQueryClient();
  return browserQueryClient;
}

/**
 * Restores the session on first load.
 *
 * The access token is memory-only, so every page load starts unauthenticated
 * and silently exchanges the httpOnly refresh cookie for a new one. `isReady`
 * gates redirects — without it, protected pages would bounce to /login for the
 * few hundred milliseconds before the refresh resolves.
 */
function SessionBootstrap({ children }: { children: ReactNode }) {
  const { setSession, setAccessToken, setReady, clear } = useAuthStore();
  const started = useRef(false);

  useEffect(() => {
    configureApiClient({
      getToken: () => useAuthStore.getState().accessToken,
      setToken: (token) => useAuthStore.getState().setAccessToken(token),
      onExpired: () => useAuthStore.getState().clear(),
    });

    // React 18 StrictMode double-invokes effects in development; without this
    // guard the bootstrap fires two refreshes, and rotation-with-reuse-detection
    // reads the second as a replay and revokes the session.
    if (started.current) return;
    started.current = true;

    void (async () => {
      try {
        const session = await api.post<AuthResponse>("/auth/refresh", undefined, { anonymous: true });
        setSession(session);
      } catch {
        clear(); // no valid cookie — anonymous browsing is a normal state
      } finally {
        setReady(true);
      }
    })();
  }, [setSession, setAccessToken, setReady, clear]);

  return <>{children}</>;
}

/**
 * Reads the saved enquiry list out of localStorage, once, on the client.
 *
 * The store sets `skipHydration` so the server render and the first client
 * render are identical; this fires straight after mount and flips `ready`.
 */
function EnquiryBootstrap({ children }: { children: ReactNode }) {
  useEffect(() => {
    hydrateEnquiryStore();
  }, []);
  return <>{children}</>;
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(getQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="light" forcedTheme="light" enableSystem={false} disableTransitionOnChange>
        <SessionBootstrap>
          <EnquiryBootstrap>{children}</EnquiryBootstrap>
        </SessionBootstrap>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
