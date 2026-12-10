"use client";
import { useState, useEffect, type FormEvent, type ReactNode } from "react";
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
let token = "",
  csrf = "",
  refreshing: Promise<boolean> | null = null;
async function rotate() {
  if (!refreshing)
    refreshing = (async () => {
      const r = await fetch("/api/auth/jwt/refresh", { method: "POST" });
      if (!r.ok) {
        token = "";
        return false;
      }
      token = (await r.json()).accessToken;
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
  if (token) headers.set("Authorization", "Bearer " + token);
  if (csrf) headers.set("X-CSRF-Token", csrf);
  const r = await fetch(path, { ...options, headers, cache: "no-store" });
  if (r.status === 401 && retry && token && (await rotate()))
    return secureFetch(path, options, false);
  if (r.status === 401 && retry && !path.includes("/login"))
    window.dispatchEvent(new Event("finops-unauthenticated"));
  return r;
}
export async function call(path: string, method = "GET", body?: unknown) {
  const r = await secureFetch(path, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const j = r.status === 204 ? {} : await r.json();
  if (!r.ok) throw Error(j.error?.message || "Request failed");
  return j;
}
function clearMfaMarker() {
  const q = new URLSearchParams(location.search);
  if (!q.has("mfa")) return;
  q.delete("mfa");
  history.replaceState(
    history.state,
    "",
    location.pathname + (q.toString() ? "?" + q.toString() : ""),
  );
}
export function AuthGate({
  children,
}: {
  children: (u: Identity, logout: () => Promise<void>) => ReactNode;
}) {
  const [user, setUser] = useState<Identity | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [mode, setMode] = useState("session"),
    [screen, setScreen] = useState("login"),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [code, setCode] = useState(""),
    [challenge, setChallenge] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.has("mfa")) {
      setScreen("mfa");
      setLoading(false);
      return;
    }
    if (q.has("authError"))
      setError("External authentication failed or identity is not linked.");
    if (q.has("invite")) {
      setScreen("invitation/accept");
      setCode(q.get("invite") || "");
    }
    if (q.has("reset")) {
      setScreen("password/reset");
      setCode(q.get("reset") || "");
    }
    (async () => {
      try {
        let r = await secureFetch("/api/auth/me", {}, false);
        if (!r.ok && (await rotate())) r = await secureFetch("/api/auth/me");
        if (r.ok) {
          const j = await r.json();
          csrf = j.csrfToken || "";
          setUser(j.user);
        }
      } finally {
        setLoading(false);
      }
    })().catch(() => setLoading(false));
  }, []);
  useEffect(() => {
    const clear = () => {
      token = "";
      csrf = "";
      setUser(null);
    };
    window.addEventListener("finops-unauthenticated", clear);
    return () => window.removeEventListener("finops-unauthenticated", clear);
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (screen === "login") {
        const j = await call("/api/auth/" + mode + "/login", "POST", {
          email,
          password,
        });
        token = j.accessToken || "";
        csrf = j.csrfToken || "";
        if (j.mfaRequired) {
          setChallenge(j.challengeToken || "");
          setCode("");
          setScreen("mfa");
        } else setUser(j.user);
      } else if (screen === "mfa") {
        const j = await call("/api/auth/mfa/login/verify", "POST", {
          code,
          ...(challenge ? { challengeToken: challenge } : {}),
        });
        token = j.accessToken || "";
        csrf = j.csrfToken || "";
        clearMfaMarker();
        setChallenge("");
        setCode("");
        setScreen("login");
        setUser(j.user);
      } else {
        await call(
          "/api/auth/" + screen,
          "POST",
          screen === "password/forgot" ? { email } : { token: code, password },
        );
        setScreen("login");
        setError(
          "Request completed. Check your reset instructions or sign in.",
        );
      }
      setPassword("");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
      setPassword("");
    }
  }
  async function logout() {
    try {
      await call(
        "/api/auth/" + (token ? "jwt" : "session") + "/logout",
        "POST",
      );
    } finally {
      token = "";
      csrf = "";
      setUser(null);
    }
  }
  if (loading) return <main>Loading secure session…</main>;
  if (user) return <>{children(user, logout)}</>;
  return (
    <main className="auth-shell">
      <section className="panel auth-panel">
        <div className="brand">
          FIN<span>OPS</span>
          <small>ENTERPRISE</small>
        </div>
        <h1>
          {screen === "login"
            ? "Sign in"
            : screen === "mfa"
              ? "Two-factor verification"
              : screen.replaceAll("/", " — ")}
        </h1>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <form className="form" onSubmit={submit}>
          {screen === "mfa" ? (
            <label>
              Authenticator or recovery code
              <input
                required
                autoFocus
                autoComplete="one-time-code"
                maxLength={64}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          ) : ["login", "password/forgot"].includes(screen) ? (
            <label>
              Email
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          ) : (
            <label>
              Invitation / reset token
              <input
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          )}
          {!["password/forgot", "mfa"].includes(screen) && (
            <label>
              Password
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}
          {screen === "login" && (
            <label>
              Authentication mode
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="session">Session / Cookie</option>
                <option value="jwt">JWT</option>
              </select>
            </label>
          )}
          <button disabled={busy}>
            {screen === "login"
              ? "Sign in"
              : screen === "mfa"
                ? "Verify code"
                : "Submit"}
          </button>
        </form>
        {screen === "login" ? (
          <>
            <div className="actions">
              <a href="/api/auth/keycloak">Continue with Keycloak</a>
              <a href="/api/auth/google">Continue with Google</a>
            </div>
            <button
              className="secondary"
              onClick={() => setScreen("password/forgot")}
            >
              Forgot password
            </button>{" "}
            <button
              className="secondary"
              onClick={() => setScreen("invitation/accept")}
            >
              Accept invitation
            </button>{" "}
            <button
              className="secondary"
              onClick={() => setScreen("password/reset")}
            >
              Reset password
            </button>
          </>
        ) : (
          <button
            className="secondary"
            disabled={busy}
            onClick={() => {
              clearMfaMarker();
              setChallenge("");
              setCode("");
              setError("");
              setScreen("login");
            }}
          >
            Back to sign in
          </button>
        )}
      </section>
    </main>
  );
}
export function TwoFactorSettings({ user }: { user: Identity }) {
  const [status, setStatus] = useState<{
    enabled: boolean;
    recoveryCodesRemaining: number;
    setupAvailable: boolean;
  } | null>(null);
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(
    null,
  );
  const [recovery, setRecovery] = useState<string[]>([]);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    call("/api/auth/mfa/status")
      .then(setStatus)
      .catch((e) => setError(e.message));
  }, []);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
      setPassword("");
      setCode("");
    }
  }
  function signInAgain() {
    setRecovery([]);
    window.location.assign("/");
  }
  if (done)
    return (
      <section className="form">
        <h3>
          {recovery.length
            ? "Two-factor authentication enabled"
            : "Two-factor authentication disabled"}
        </h3>
        {recovery.length > 0 && (
          <>
            <p>
              Save these single-use recovery codes somewhere secure. They will
              not be shown again.
            </p>
            <ul>
              {recovery.map((c) => (
                <li key={c}>
                  <code>{c}</code>
                </li>
              ))}
            </ul>
          </>
        )}
        <p>
          All existing sessions and refresh tokens were revoked. Sign in again
          to continue.
        </p>
        <button onClick={signInAgain}>
          {recovery.length
            ? "I have saved my codes — sign in"
            : "Sign in again"}
        </button>
      </section>
    );
  return (
    <section className="form">
      <h3>Two-factor authentication</h3>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!status ? (
        <p>Loading security settings…</p>
      ) : (
        <>
          <p>
            Status:{" "}
            <strong>{status.enabled ? "Enabled" : "Not enabled"}</strong>
          </p>
          <p>
            Use an authenticator app for a rotating six-digit code. Changes
            require a sign-in within the last ten minutes.
          </p>
          {status.enabled ? (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await call("/api/auth/mfa/disable", "POST", { code });
                  setDone(true);
                });
              }}
            >
              <p>Recovery codes remaining: {status.recoveryCodesRemaining}</p>
              <label>
                Authenticator or recovery code
                <input
                  required
                  autoComplete="one-time-code"
                  maxLength={64}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              <button disabled={busy} className="secondary">
                Disable two-factor authentication
              </button>
            </form>
          ) : !status.setupAvailable ? (
            <p>
              Enrollment is unavailable until an administrator configures the
              server encryption key.
            </p>
          ) : setup ? (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  const result = await call("/api/auth/mfa/enable", "POST", {
                    code,
                  });
                  setRecovery(result.recoveryCodes);
                  setSetup(null);
                  setDone(true);
                });
              }}
            >
              <p>
                Add a time-based account in your authenticator app using this
                setup key (SHA-1, six digits, 30 seconds). Do not share it.
              </p>
              <code>{setup.secret}</code>
              <a href={setup.uri}>Open authenticator app</a>
              <label>
                Six-digit verification code
                <input
                  required
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              <button disabled={busy}>Confirm and enable 2FA</button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setSetup(null);
                  setCode("");
                }}
              >
                Cancel
              </button>
            </form>
          ) : (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () =>
                  setSetup(
                    await call("/api/auth/mfa/enroll", "POST", { password }),
                  ),
                );
              }}
            >
              {user.linkedProviders.includes("local") && (
                <label>
                  Current password (required for local sign-in)
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
              )}
              <button disabled={busy}>Set up authenticator</button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
const rootRoles = [
  "System Administrator",
  "Manager",
  "Operations Reviewer",
  "Senior Reviewer",
  "Compliance Reviewer",
  "Risk Analyst",
  "Auditor",
  "Customer",
];
export default function SecurityWorkspace({
  user,
  initialTab = "profile",
}: {
  user: Identity;
  initialTab?: string;
}) {
  const [tab, setTab] = useState(initialTab),
    [rows, setRows] = useState<any[]>([]),
    [roles, setRoles] = useState<any[]>([]),
    [perms, setPerms] = useState<any[]>([]),
    [detail, setDetail] = useState<any>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState(""),
    [sort, setSort] = useState("email"),
    [roleFilter, setRoleFilter] = useState(""),
    [providerFilter, setProviderFilter] = useState(""),
    [form, setForm] = useState<any>({
      firstName: user.firstName,
      lastName: user.lastName,
    }),
    [selected, setSelected] = useState<string[]>([]);
  const admin = user.permissions.includes("users.read"),
    audit = user.permissions.includes("audit.read"),
    riskAccess = user.permissions.some((p) =>
      ["risk.cases.assign", "risk.cases.manage"].includes(p),
    );
  async function load() {
    setError("");
    const path: Record<string, string> = {
      sessions: "/api/auth/sessions",
      history: "/api/auth/history",
      users: "/api/users",
      roles: "/api/roles",
      audit: "/api/security/audit",
      cases: "/api/risk-cases",
    };
    if (path[tab]) setRows((await call(path[tab])).data);
    if (admin) {
      setRoles((await call("/api/roles")).data);
      setPerms((await call("/api/permissions")).data);
    }
  }
  useEffect(() => {
    setRows([]);
    setDetail(null);
    setNotice("");
    setForm(
      tab === "profile"
        ? { firstName: user.firstName, lastName: user.lastName }
        : {},
    );
    setSelected([]);
    load().catch((e) => setError(e.message));
  }, [tab]);
  async function run(fn: () => Promise<void>) {
    setError("");
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }
  const input = (k: string, label: string, type = "text") => (
    <label>
      {label}
      <input
        type={type}
        value={form[k] || ""}
        onChange={(e) => setForm({ ...form, [k]: e.target.value })}
      />
    </label>
  );
  const choices = (values: string[]) => (
    <div className="security-choices">
      {values.map((v) => (
        <label key={v}>
          <input
            type="checkbox"
            checked={selected.includes(v)}
            onChange={(e) =>
              setSelected(
                e.target.checked
                  ? [...selected, v]
                  : selected.filter((x) => x !== v),
              )
            }
          />
          {v}
        </label>
      ))}
    </div>
  );
  async function link(p: string) {
    const r = await secureFetch("/api/auth/" + p + "/link", {
      method: "POST",
      redirect: "manual",
    });
    if (r.type === "opaqueredirect") {
      // navigation is initiated by a same-origin POST form instead (CSRF header cannot be set on form)
      throw Error(
        "Provider link redirect could not be read. Use the link-start API response.",
      );
    }
    if (!r.ok) throw Error("Link failed");
    location.href = (await r.json()).url;
  }
  return (
    <section className="panel">
      <h2>Identity &amp; access management</h2>
      <div className="actions">
        {[
          "profile",
          "security",
          "two-factor",
          "sessions",
          "history",
          ...(admin ? ["users", "roles"] : []),
          ...(audit ? ["audit"] : []),
          ...(riskAccess ? ["cases"] : []),
        ].map((t) => (
          <button
            className={t === tab ? "" : "secondary"}
            key={t}
            onClick={() => {
              setRows([]);
              setDetail(null);
              setTab(t);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && <p className="notice">{notice}</p>}
      {tab === "profile" && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await call("/api/auth/me", "PATCH", form);
              setNotice("Profile saved");
            });
          }}
        >
          {input("firstName", "First name")}
          {input("lastName", "Last name")}
          <p>
            {user.email} · {user.roles.join(", ")}
          </p>
          <button>Save profile</button>
        </form>
      )}
      {tab === "two-factor" && <TwoFactorSettings user={user} />}
      {tab === "security" && (
        <>
          <h3>Change password</h3>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await call("/api/auth/password/change", "POST", form);
                setNotice("Password changed. Sign in again.");
              });
            }}
          >
            {input("currentPassword", "Current password", "password")}
            {input("password", "New password", "password")}
            <button>Change password</button>
          </form>
          <h3>Linked providers</h3>
          <p>{user.linkedProviders.join(", ")}</p>
          {["keycloak", "google"].map((p) => (
            <div className="actions" key={p}>
              <button onClick={() => run(() => link(p))}>Link {p}</button>
              <button
                className="secondary"
                onClick={() =>
                  run(async () => {
                    await call("/api/auth/identities/" + p, "DELETE");
                    setNotice("Provider removed. Refresh profile.");
                  })
                }
              >
                Unlink {p}
              </button>
            </div>
          ))}
        </>
      )}
      {tab === "users" && (
        <>
          <div className="cards">
            {["Total", "Active", "Pending", "Suspended", "Disabled"].map(
              (s) => (
                <article key={s}>
                  <small>{s} users</small>
                  <strong>
                    {s === "Total"
                      ? rows.length
                      : rows.filter((r) => r.status === s).length}
                  </strong>
                </article>
              ),
            )}
          </div>
          <h3>{detail ? "Edit user" : "Create / invite user"}</h3>
          {detail && (
            <dl>
              <div>
                <dt>Internal user ID</dt>
                <dd>{detail.id}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{detail.status}</dd>
              </div>
              <div>
                <dt>Linked providers</dt>
                <dd>{detail.linkedProviders.join(", ")}</dd>
              </div>
              <div>
                <dt>Last login</dt>
                <dd>{detail.lastLoginAt || "—"}</dd>
              </div>
            </dl>
          )}
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                if (detail) {
                  await call("/api/users/" + detail.id, "PATCH", form);
                  await call("/api/users/" + detail.id + "/roles", "PUT", {
                    roles: selected,
                  });
                } else {
                  const j = await call("/api/users", "POST", {
                    ...form,
                    roles: selected,
                  });
                  setNotice(
                    j.invitationToken
                      ? "Invitation link: " +
                          location.origin +
                          "/?invite=" +
                          j.invitationToken
                      : "User created",
                  );
                }
                setDetail(null);
                setForm({});
                setSelected([]);
              });
            }}
          >
            {input("firstName", "First name")}
            {input("lastName", "Last name")}
            {input("email", "Email", "email")}
            {!detail && (
              <>
                {input(
                  "password",
                  "Initial password (blank to invite)",
                  "password",
                )}
                {selected.includes("Customer") &&
                  input("customerId", "Existing client ID")}
              </>
            )}
            {choices(roles.length ? roles.map((r) => r.name) : rootRoles)}
            <button>{detail ? "Save user" : "Create user"}</button>
          </form>
          <button
            className="secondary"
            onClick={() => {
              setDetail(null);
              setForm({});
              setSelected([]);
            }}
          >
            New user
          </button>
          <div className="filters">
            <input
              placeholder="Search users"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {["Active", "Pending", "Suspended", "Disabled"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select
              aria-label="Filter role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="">All roles</option>
              {roles.map((r) => (
                <option key={r.name}>{r.name}</option>
              ))}
            </select>
            <select
              aria-label="Filter authentication provider"
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
            >
              <option value="">All providers</option>
              {["local", "keycloak", "google"].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              {["email", "firstName", "status", "lastLoginAt"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  {[
                    "Name",
                    "Email",
                    "Roles",
                    "Status",
                    "Providers",
                    "Last login",
                    "Actions",
                  ].map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows
                  .filter(
                    (r) =>
                      r.id &&
                      Array.isArray(r.roles) &&
                      Array.isArray(r.linkedProviders) &&
                      (!status || r.status === status) &&
                      (!roleFilter || r.roles?.includes(roleFilter)) &&
                      (!providerFilter ||
                        r.linkedProviders?.includes(providerFilter)) &&
                      JSON.stringify(r)
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                  )
                  .sort((a, b) =>
                    String(a[sort] || "").localeCompare(String(b[sort] || "")),
                  )
                  .map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.firstName} {r.lastName}
                      </td>
                      <td>{r.email}</td>
                      <td>{r.roles.join(", ")}</td>
                      <td>
                        <span className={"badge " + r.status.toLowerCase()}>
                          {r.status}
                        </span>
                      </td>
                      <td>{r.linkedProviders.join(", ")}</td>
                      <td>{r.lastLoginAt || "—"}</td>
                      <td>
                        <button
                          onClick={() => {
                            setDetail(r);
                            setForm({
                              firstName: r.firstName,
                              lastName: r.lastName,
                              email: r.email,
                            });
                            setSelected(r.roles);
                          }}
                        >
                          View / edit
                        </button>
                        <button
                          onClick={() =>
                            run(async () => {
                              await call(
                                "/api/users/" + r.id + "/status",
                                "PATCH",
                                {
                                  status:
                                    r.status === "Active"
                                      ? "Suspended"
                                      : "Active",
                                },
                              );
                            })
                          }
                        >
                          {r.status === "Active" ? "Suspend" : "Activate"}
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tab === "roles" && (
        <>
          <h3>Role management and permission matrix</h3>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await call(
                  detail
                    ? "/api/roles/" + encodeURIComponent(detail._id)
                    : "/api/roles",
                  detail ? "PATCH" : "POST",
                  { name: form.name, permissions: selected },
                );
                setDetail(null);
                setSelected([]);
                setForm({});
              });
            }}
          >
            {input("name", "Custom role name")}
            {choices(perms.map((p) => p.name))}
            <button>
              {detail ? "Save permissions" : "Create custom role"}
            </button>
          </form>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Permission</th>
                  {roles.map((r) => (
                    <th key={r._id}>{r.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {perms.map((p) => (
                  <tr key={p._id}>
                    <td>{p.name}</td>
                    {roles.map((r) => (
                      <td key={r._id}>
                        {r.permissions.includes(p.name) ? "✓" : "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {roles
            .filter((r) => !r.system)
            .map((r) => (
              <button
                key={r._id}
                onClick={() => {
                  setDetail(r);
                  setForm({ name: r.name });
                  setSelected(r.permissions);
                }}
              >
                Edit {r.name}
              </button>
            ))}
        </>
      )}
      {tab === "cases" && (
        <>
          <h3>Assigned risk cases</h3>
          {user.permissions.includes("risk.cases.assign") && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await call("/api/risk-cases", "POST", form);
                  setForm({});
                });
              }}
            >
              {input("title", "Case title")}
              {input("assessmentId", "Assessment ID")}
              {input("assignedUserId", "Risk Analyst user ID")}
              <button>Create and assign case</button>
            </form>
          )}
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  {[
                    "Title",
                    "Assessment",
                    "Assigned user",
                    "Status",
                    "Action",
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r._id}>
                    <td>{r.title}</td>
                    <td>{r.assessmentId}</td>
                    <td>{r.assignedUserId}</td>
                    <td>{r.status}</td>
                    <td>
                      {user.permissions.includes("risk.cases.manage") && (
                        <button
                          onClick={() => {
                            setDetail(r);
                            setForm({ status: r.status, notes: r.notes });
                          }}
                        >
                          Investigate
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {detail && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await call("/api/risk-cases/" + detail._id, "PATCH", form);
                  setDetail(null);
                });
              }}
            >
              <label>
                Status
                <select
                  value={form.status || "Open"}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                >
                  {["Open", "Investigating", "Resolved"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Investigation notes
                <textarea
                  value={form.notes || ""}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </label>
              <button>Save case</button>
            </form>
          )}
        </>
      )}
      {["sessions", "history", "audit"].includes(tab) && (
        <>
          <input
            placeholder="Filter records"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  {(tab === "sessions"
                    ? [
                        "Provider",
                        "Device",
                        "Created",
                        "Activity",
                        "Expires",
                        "Current",
                        "Action",
                      ]
                    : [
                        "Timestamp",
                        "Actor",
                        "Event",
                        "Provider",
                        "Result",
                        "Details",
                      ]
                  ).map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows
                  .filter((r) =>
                    JSON.stringify(r)
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )
                  .map((r) => (
                    <tr key={r._id}>
                      {tab === "sessions" ? (
                        <>
                          <td>{r.provider}</td>
                          <td>{r.device}</td>
                          <td>{r.createdAt}</td>
                          <td>{r.lastActivity}</td>
                          <td>{r.expiresAt}</td>
                          <td>{r.current ? "Current" : ""}</td>
                          <td>
                            <button
                              onClick={() =>
                                run(async () => {
                                  await call(
                                    "/api/auth/sessions/" + r._id,
                                    "DELETE",
                                  );
                                })
                              }
                            >
                              Revoke
                            </button>
                          </td>
                        </>
                      ) : (
                        <>
                          <td>{r.timestamp}</td>
                          <td>{r.actorUserId}</td>
                          <td>{r.eventType}</td>
                          <td>{r.provider}</td>
                          <td>{r.result}</td>
                          <td>{JSON.stringify(r.metadata)}</td>
                        </>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
