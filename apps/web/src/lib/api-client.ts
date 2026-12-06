/**
 * Typed API client.
 *
 * Two things make this more than a fetch wrapper:
 *
 *  1. The access token lives in **memory only** (see stores/auth-store). Putting
 *     it in localStorage hands it to any injected script. The refresh token is
 *     an httpOnly cookie the browser sends automatically and JS cannot read.
 *
 *  2. A 401 triggers a single refresh attempt and replays the original request.
 *     Concurrent 401s share one in-flight refresh — otherwise ten parallel
 *     requests fire ten rotations, and because refresh tokens rotate with reuse
 *     detection, nine of them would look like token theft and nuke the session.
 */

import { ApiError, type ApiErrorBody } from "./api-error";

// A production build may be deployed before the optional Railway API. In that
// case, use a same-origin path so catalogue hooks can cleanly fall back to the
// built-in storefront data instead of trying to contact the visitor's own
// `localhost` (which can never be our server).
const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "/api/v1";

/**
 * Tenant resolution.
 *
 * Phase 4 reads a single tenant from the environment. Phase 5 replaces this with
 * host-based resolution (subdomain or custom domain → tenant), which is why every
 * call already sends the header rather than assuming a default server-side.
 */
export const TENANT_ID = process.env.NEXT_PUBLIC_TENANT_ID ?? "";

type TokenGetter = () => string | null;
type TokenSetter = (token: string | null) => void;

let getAccessToken: TokenGetter = () => null;
let setAccessToken: TokenSetter = () => {};
let onSessionExpired: () => void = () => {};

/** Wired once from the auth store, so this module has no store dependency. */
export function configureApiClient(opts: {
  getToken: TokenGetter;
  setToken: TokenSetter;
  onExpired: () => void;
}): void {
  getAccessToken = opts.getToken;
  setAccessToken = opts.setToken;
  onSessionExpired = opts.onExpired;
}

export interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  /**
   * Raw binary body, sent as-is with no JSON encoding — used by the BOQ upload,
   * where the API takes the file bytes directly rather than multipart.
   */
  rawBody?: BodyInit;
  /** Skip the Authorization header (login, register, refresh). */
  anonymous?: boolean;
  /** Internal: prevents infinite retry loops. */
  _isRetry?: boolean;
}

/** Shared in-flight refresh, so N concurrent 401s produce exactly one rotation. */
let refreshPromise: Promise<boolean> | null = null;

async function refreshAccessToken(): Promise<boolean> {
  refreshPromise ??= (async () => {
    try {
      const res = await fetch(`${BASE_URL}/auth/refresh`, {
        method: "POST",
        credentials: "include", // sends the httpOnly refresh cookie
        headers: { "content-type": "application/json" },
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { accessToken?: string };
      if (!data.accessToken) return false;
      setAccessToken(data.accessToken);
      return true;
    } catch {
      return false;
    } finally {
      // Cleared on the next tick so every awaiter observes the same result
      // before a fresh attempt becomes possible.
      queueMicrotask(() => {
        refreshPromise = null;
      });
    }
  })();

  return refreshPromise;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, rawBody, anonymous, _isRetry, headers, ...init } = options;

  const token = anonymous ? null : getAccessToken();

  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      // rawBody carries its own content-type from the caller (the file's MIME).
      ...(body !== undefined && rawBody === undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(TENANT_ID ? { "x-tenant-id": TENANT_ID } : {}),
      ...(headers as Record<string, string> | undefined),
    },
    ...(rawBody !== undefined
      ? { body: rawBody }
      : body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
  });

  if (res.status === 401 && !anonymous && !_isRetry) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, _isRetry: true });
    }
    setAccessToken(null);
    onSessionExpired();
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  const payload: unknown = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const errBody = payload as ApiErrorBody | null;
    throw new ApiError(
      errBody?.error?.message ?? `Request failed with status ${res.status}`,
      res.status,
      errBody?.error?.code ?? "UNKNOWN",
      errBody?.error?.details,
      errBody?.requestId,
    );
  }

  return payload as T;
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => apiFetch<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiFetch<T>(path, { ...options, method: "POST", body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiFetch<T>(path, { ...options, method: "PATCH", body }),
  delete: <T>(path: string, options?: RequestOptions) =>
    apiFetch<T>(path, { ...options, method: "DELETE" }),
};

/**
 * Server-side fetch for React Server Components.
 *
 * Separate from `apiFetch` because it must never touch the in-memory token
 * (there is no browser session on the server) and because catalogue reads are
 * cached with tag-based revalidation.
 */
export async function serverFetch<T>(
  path: string,
  options: { revalidate?: number; tags?: string[] } = {},
): Promise<T> {
  /**
   * A network failure (API down, DNS, refused connection) rejects with a bare
   * `TypeError: fetch failed`, which callers cannot distinguish from a bug and
   * which surfaces as a blank 500. Converting it here means every caller sees
   * one error type and can decide what the customer should be shown.
   */
  let res: Response;
  if (BASE_URL.startsWith("/")) {
    throw new ApiError("Catalogue is using the built-in storefront data", 503, "UPSTREAM_UNAVAILABLE");
  }
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      headers: TENANT_ID ? { "x-tenant-id": TENANT_ID } : {},
      next: {
        revalidate: options.revalidate ?? 300,
        ...(options.tags ? { tags: options.tags } : {}),
      },
    });
  } catch {
    throw new ApiError("Catalogue is unreachable", 503, "UPSTREAM_UNAVAILABLE");
  }

  if (!res.ok) {
    const text = await res.text();
    let body: ApiErrorBody | null = null;
    try {
      body = text ? (JSON.parse(text) as ApiErrorBody) : null;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(
      body?.error?.message ?? `Request failed with status ${res.status}`,
      res.status,
      body?.error?.code ?? "UNKNOWN",
    );
  }

  return (await res.json()) as T;
}
