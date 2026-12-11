"use client";
import { useState, useEffect, type FormEvent, type ReactNode } from "react";
import {
  call,
  secureFetch,
  rotate,
  credentials,
  type Identity,
} from "./client";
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
          credentials.csrf = j.csrfToken || "";
          setUser(j.user);
        }
      } finally {
        setLoading(false);
      }
    })().catch(() => setLoading(false));
  }, []);
  useEffect(() => {
    const clear = () => {
      credentials.token = "";
      credentials.csrf = "";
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
        credentials.token = j.accessToken || "";
        credentials.csrf = j.csrfToken || "";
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
        credentials.token = j.accessToken || "";
        credentials.csrf = j.csrfToken || "";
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
        "/api/auth/" + (credentials.token ? "jwt" : "session") + "/logout",
        "POST",
      );
    } finally {
      credentials.token = "";
      credentials.csrf = "";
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
