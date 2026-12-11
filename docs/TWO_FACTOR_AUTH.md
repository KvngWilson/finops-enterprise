# Two-factor authentication (2FA)

FinOps implements application-level, opt-in TOTP for all eight existing roles. Once enrolled, every supported primary authentication method (local session/cookie, JWT, Google and Keycloak) requires a FinOps second factor before the application creates an authenticated session or token family. Provider MFA, if configured separately, does not bypass the FinOps challenge. This does not mandate enrollment for any role or implement transaction-level step-up approval.

## Deployment

Generate a persistent 32-byte secret with `openssl rand -hex 32` (or `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`). Set `MFA_ENCRYPTION_KEY` in the existing `.env` and restart with `docker compose up --build -d`. Never commit or publish the key. Back it up securely and preserve it across container restarts and releases. Set the same secret in the GitHub production environment for CD; CI creates an ephemeral key for its disposable database. Existing accounts work without the key, but enrollment is unavailable; already enrolled accounts cannot bypass 2FA when the key is missing. A valid unused recovery code can still authenticate. A malformed nonempty key prevents startup. There is no automated key rotation or administrative MFA bypass in this patch. Use HTTPS and trusted proxy configuration outside local development.

## User guide

1. Sign in and open **Identity & security → two-factor** within ten minutes of signing in. Local password/JWT users must re-enter their current password; federated users use their recent FinOps sign-in (not a guaranteed upstream password re-prompt).
2. Choose **Set up authenticator**, enter the displayed setup key in a compatible authenticator app, or use the `otpauth://` link. Use time-based codes, SHA-1, six digits, and a 30-second period. No third-party QR service receives the secret; manual setup is supported, QR rendering is not included.
3. Enter a valid six-digit code. The server returns ten single-use recovery codes once. Store them securely offline or in a password manager. Existing sessions and token families are revoked; sign in again after saving them.
4. On each subsequent sign-in, complete the primary authentication and enter a new authenticator code or unused recovery code. A code already used during setup or login cannot be used again; wait for the next code or use a recovery code.
5. To disable, sign in again if necessary, open the two-factor tab and provide a new authenticator or recovery code. All previous sessions are revoked again. To replace an authenticator, disable and re-enroll; this intentionally creates a brief interval without 2FA.

If a phone is lost, sign in using a saved recovery code. If every factor is lost, contact the system administrator for an independently verified recovery procedure. There is deliberately no self-service email/SMS fallback, no admin reset API, and no way for the normal password reset endpoint to remove 2FA. Do not manually edit the user record without a documented, audited identity-verification process.

## REST API

All routes use `/api/auth` and JSON. Session-authenticated mutations require the existing CSRF header; JWT calls use the existing bearer token. Responses are `Cache-Control: no-store`.

| Method | Path                             | Request / result                                                                                                                          |
| ------ | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/mfa/status`                    | Authenticated; enabled, remaining recovery codes, setup availability                                                                      |
| POST   | `/mfa/enroll`                    | Authenticated, recent login; `{password}` for local users; returns `{secret, uri, expiresIn}`                                             |
| POST   | `/mfa/enable`                    | Authenticated, recent login; `{code}`; returns one-time `{recoveryCodes, signInRequired}`                                                 |
| POST   | `/mfa/disable`                   | Authenticated, recent login; `{code}`; revokes credentials and returns `{signInRequired}`                                                 |
| POST   | `/session/login` or `/jwt/login` | For enrolled users, HTTP 202 `{mfaRequired:true, challengeToken, expiresIn:300}` with no authenticated session/JWT                        |
| POST   | `/mfa/login/verify`              | `{challengeToken,code}` for local/JWT; `{code}` with browser cookie for Google/Keycloak; success returns original session or JWT response |

The OIDC callback redirects enrolled users to `/?mfa=1`; a short-lived pending challenge is associated with the server-side browser session. Local challenge tokens must be kept in memory and never put in URLs, logs or local storage. Error codes include MFA_CHALLENGE, MFA_INVALID, MFA_REAUTH, MFA_ENROLLMENT and MFA_RATE_LIMIT. A 202 is not authenticated access. After five attempts or five minutes, repeat primary sign-in; the per-account rate limit is ten verification attempts in each five-minute fixed window. Existing IP rate limits also apply.

## Data and security model

- `users.mfa`: AES-256-GCM encrypted 160-bit TOTP secret (random nonce, user-bound AAD), last accepted counter, SHA-256 digests of ten random 128-bit recovery codes, and enrollment timestamp. `users.authVersion` invalidates older credentials. Neither the MFA object nor the revision is included in public user responses.
- `mfaEnrollments`: encrypted temporary secret, originating auth registry ID, auth revision and ten-minute TTL.
- `mfaChallenges`: SHA-256 challenge-token identifier, provider, user reference, revision, attempt count and five-minute TTL.
- `mfaAttempts`: per-user fixed-window counter with expiry. Expiration is checked in queries; TTL cleanup is asynchronous.
- Session and token-family registries record auth revision and MFA verification state. Protected requests and JWT refresh verify both. Enable/disable changes revision and revokes old sessions and challenges. Factor consumption uses atomic conditional writes, preventing repeated use even across concurrent requests. TOTP accepts at most ±1 time step and monotonically advances the accepted counter.
- Existing security audit events include enrollment started, enabled, challenge, success, failure and disabled. No code, setup key, recovery digest or challenge token is put in audit metadata. Session/refresh tokens are only issued after verification. Password reset retains the existing MFA setting and revokes sessions and challenges.

The application-level TOTP is not phishing-resistant; consider WebAuthn/passkeys, enforced enrollment for privileged roles, centrally managed recovery and independent security review for production financial services. A newly authenticated application session does not guarantee a fresh upstream IdP password prompt. The existing proxy IP trust setting assumes direct backend access is restricted to the trusted reverse proxy.

## Tests

`cd backend && node --test test/mfa.test.js` runs portable crypto and policy tests. `docker compose exec -T -e RUN_INTEGRATION=1 backend node --test test/mfa.integration.test.js` runs HTTP/MongoDB coverage. `cd frontend && npm test` runs frontend component tests. Existing CI executes the backend and frontend suites and the full integration suite against the Compose replica set. Verify live Google and Keycloak sign-in manually with an enrolled, linked test account (Google credentials and provider configuration are required). Do not use actual customer identities or production recovery codes in screenshots or test artifacts.
