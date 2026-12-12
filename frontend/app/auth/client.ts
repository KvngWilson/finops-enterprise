export type Identity = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  permissions: string[];
  linkedProviders: string[];
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
};
export const credentials = { token: "", csrf: "" };
let refreshing: Promise<boolean> | null = null;
export async function rotate() {
  if (!refreshing)
    refreshing = (async () => {
      const r = await fetch("/api/auth/jwt/refresh", { method: "POST" });
      if (!r.ok) {
        credentials.token = "";
        return false;
      }
      credentials.token = (await r.json()).accessToken;
      return true;
    })().finally(() => {
      refreshing = null;
    });
  return refreshing;
}
export async function secureFetch(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<Response> {
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  if (credentials.token) headers.set("Authorization", "Bearer " + credentials.token);
  if (credentials.csrf) headers.set("X-CSRF-Token", credentials.csrf);
  const r = await fetch(path, { ...options, headers, cache: "no-store" });
  if (r.status === 401 && retry && credentials.token && (await rotate()))
    return secureFetch(path, options, false);
  if (r.status === 401 && retry && !path.includes("/login"))
    window.dispatchEvent(new Event("finops-unauthenticated"));
  return r;
}
export class ApiRequestError extends Error {
  constructor(message: string, public readonly status: number, public readonly code: string, public readonly retryAfter: string | null = null) {
    super(message);
    this.name = "ApiRequestError";
  }
}
// Untyped legacy callers are migrated feature by feature. New feature clients
// must supply their explicit response type.
export async function requestJson<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const r = await secureFetch(path, options);
  let j: unknown;
  try {
    j = r.status === 204 ? {} : await r.json();
  } catch {
    if (r.ok) throw new ApiRequestError("Invalid JSON response", r.status, "INVALID_RESPONSE");
  }
  if (!r.ok) {
    const error = j && typeof j === "object" && "error" in j && j.error &&
      typeof j.error === "object" ? j.error as Record<string, unknown> : {};
    throw new ApiRequestError(
      typeof error.message === "string" ? error.message : `Request failed (${r.status})`,
      r.status,
      typeof error.code === "string" ? error.code : "REQUEST_FAILED",
      r.headers.get("Retry-After"),
    );
  }
  return j as T;
}
export function call<T = any>(path: string, method = "GET", body?: unknown) {
  return requestJson<T>(path, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
