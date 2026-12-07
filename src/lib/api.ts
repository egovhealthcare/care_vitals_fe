const TOKEN_KEY = "care_access_token";

export class ApiError extends Error {
  constructor(public status: number) {
    super(`Request failed with status ${status}`);
    this.name = "ApiError";
  }
}

interface Page<T> {
  results: T[];
}

async function request<T>(path: string, init: RequestInit, signal?: AbortSignal): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) throw new ApiError(401);
  const base = String(window.CARE_API_URL || "").replace(/\/+$/, "");
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new ApiError(response.status);
  return response.json() as Promise<T>;
}

/** GET to the CARE API with the signed-in user's token. */
export const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, { method: "GET" }, signal);

/**
 * POST for read-only query endpoints only (observation/analyse takes its
 * codes in the body). The plugin never creates or changes records.
 */
export const post = <T>(path: string, body: unknown, signal?: AbortSignal) =>
  request<T>(path, { method: "POST", body: JSON.stringify(body) }, signal);

/** Like get(), but returns an empty page instead of throwing (for optional sections). */
export async function getPage<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  try {
    return (await get<Page<T>>(path, signal)).results ?? [];
  } catch (error) {
    if (signal?.aborted) throw error;
    return [];
  }
}
