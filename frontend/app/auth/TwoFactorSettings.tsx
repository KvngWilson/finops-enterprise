"use client";
import { useState, useEffect } from "react";
import { call, type Identity } from "./client";
export function TwoFactorSettings({ user }: { user: Identity }) {
  const [status, setStatus] = useState<{
    enabled: boolean;
    required?: boolean;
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
          {status.enabled && status.required ? <p>Two-factor authentication is required by your administrator. Recovery codes remaining: {status.recoveryCodesRemaining}.</p> : status.enabled ? (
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
