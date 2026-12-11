export type Identity = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  permissions: string[];
  linkedProviders: string[];
  mfaEnabled?: boolean;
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
export async function requestJson(path: string, options: RequestInit = {}) {
  const r = await secureFetch(path, options);
  const j = r.status === 204 ? {} : await r.json();
  if (!r.ok) throw Error(j.error?.message || "Request failed");
  return j;
}
export function call(path: string, method = "GET", body?: unknown) {
  return requestJson(path, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
