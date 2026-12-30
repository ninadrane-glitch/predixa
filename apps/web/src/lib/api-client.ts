import { AUTH_COOKIE_NAMES, CSRF_HEADER_NAME } from "@aii/shared";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/api/v1";

export function getApiBaseUrl(): string {
  return API_BASE_URL;
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCookie(AUTH_COOKIE_NAMES.CSRF);
  if (existing) return existing;

  const res = await fetch(`${API_BASE_URL}/auth/csrf`, {
    method: "GET",
    credentials: "include",
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { csrfToken?: string };
  return data.csrfToken ?? readCookie(AUTH_COOKIE_NAMES.CSRF);
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * True for the rejection `fetch` produces when its signal is aborted.
 *
 * Checked by name rather than `instanceof DOMException`, which is not
 * reliable across realms, and the shape differs between browsers and the
 * Node runtime the pages are also rendered in.
 */
export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    body?: unknown;
    skipRefreshRetry?: boolean;
    /**
     * Abort the request when the caller no longer wants the answer — a
     * screen whose filters changed while this was in flight, for instance.
     * An aborted request rejects with the `AbortError` itself rather than a
     * connection message, so the caller can tell "I cancelled this" from
     * "the server is down".
     */
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};

  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;

  if (options.body !== undefined && !isFormData) {
    headers["Content-Type"] = "application/json";
  }

  if (method !== "GET") {
    const csrfToken = await ensureCsrfToken();
    if (csrfToken) {
      headers[CSRF_HEADER_NAME] = csrfToken;
    }
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      credentials: "include",
      headers,
      signal: options.signal,
      body:
        options.body === undefined
          ? undefined
          : isFormData
            ? (options.body as FormData)
            : JSON.stringify(options.body),
    });
  } catch (err) {
    // A request the caller cancelled is not a failure to reach the server,
    // and reporting it as one would put "API server unreachable" on screen
    // every time someone changed a filter.
    if (isAbortError(err)) throw err;
    throw new ApiError(
      0,
      `Unable to reach API server (${API_BASE_URL}). Verify apps/api, PostgreSQL, and Redis are running.`,
    );
  }

  if (
    response.status === 401 &&
    !options.skipRefreshRetry &&
    !path.startsWith("/auth/login") &&
    !path.startsWith("/auth/register") &&
    !path.startsWith("/auth/refresh")
  ) {
    const csrfToken = await ensureCsrfToken();
    const refreshRes = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {},
    });
    if (refreshRes.ok) {
      return apiRequest<T>(path, { ...options, skipRefreshRetry: true });
    }
  }

  const text = await response.text();
  const payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};

  if (!response.ok) {
    const message =
      typeof payload.message === "string"
        ? payload.message
        : Array.isArray(payload.message)
          ? payload.message.join(", ")
          : `Request failed (${String(response.status)})`;
    throw new ApiError(response.status, message);
  }

  return payload as T;
}

export async function apiDownloadText(
  path: string,
  skipRefreshRetry = false,
): Promise<{ text: string; fileName: string | null }> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "GET",
    credentials: "include",
  });

  if (response.status === 401 && !skipRefreshRetry) {
    const csrfToken = await ensureCsrfToken();
    const refreshRes = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {},
    });
    if (refreshRes.ok) {
      return apiDownloadText(path, true);
    }
  }

  const text = await response.text();
  if (!response.ok) {
    let message = `Download failed (${String(response.status)})`;
    try {
      const parsed = JSON.parse(text) as { message?: string | string[] };
      if (typeof parsed.message === "string") message = parsed.message;
      else if (Array.isArray(parsed.message)) message = parsed.message.join(", ");
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(response.status, message);
  }

  const disposition = response.headers.get("content-disposition") ?? "";
  const match = disposition.match(/filename="?([^"]+)"?/i);
  return {
    text,
    fileName: match?.[1] ?? null,
  };
}
