# Identity provider and account setup

[Return to README](../README.md)

## Internal accounts

The application account is the authority for identity, account status and financial permissions. Sign in with the bootstrap administrator after startup. In **Identity & security → Users**, create separate active users for each role you intend to test. An initial password activates an account; an invitation can be used instead to establish credentials. Assign each Customer to an existing client record. A provider account does not create an authorized staff identity automatically.

## Keycloak

1. Start the stack and open `http://localhost:8081/admin/` with the Keycloak administrator credentials.
2. Select realm `finops-enterprise` and client `finops-web`.
3. Confirm client authentication and Standard Flow are enabled, Direct Access Grants are disabled, PKCE uses S256, and the redirect URI is `http://localhost:3128/api/auth/keycloak/callback`.
4. Confirm the client secret agrees with `KEYCLOAK_CLIENT_SECRET`. If an existing realm was retained, adjust the client manually if needed.
5. Create a test employee in Keycloak and set credentials. Create the corresponding internal FinOps account separately with the intended roles.
6. Sign into FinOps in Session mode. In security settings, link Keycloak and complete the provider authorization flow.
7. Sign out of FinOps, select Continue with Keycloak, and confirm the same internal user and permissions are resolved.

The public issuer is `${KEYCLOAK_PUBLIC_URL}/realms/finops-enterprise`; private backend token and key requests use the internal Keycloak endpoint. FinOps logout invalidates the application's session, but the provider's SSO session may persist. Use a private browser or provider logout to test a new provider login.

## Google OpenID Connect

1. Configure a Google Cloud OAuth consent screen and Web application client.
2. Register `http://localhost:3128/api/auth/google/callback` exactly as an authorized redirect URI. Add test users when the consent screen is in testing mode.
3. Add the client ID and secret to the local `.env` and recreate the backend: `docker compose up -d --force-recreate backend`.
4. Authenticate to an existing internal FinOps account using Session mode and link Google through security settings.
5. Sign out of FinOps and use Continue with Google; confirm the internal identity and role set remain unchanged.

Unlinked provider subjects are rejected; an email match alone is not authorization to link an identity. Google authentication requires real OAuth configuration and consent; use dedicated test accounts.

## Local email delivery

For invitations and password-reset messages without external SMTP, add to `.env`:

```dotenv
SMTP_URL=smtp://mailpit:1025
SMTP_FROM=finops@example.test
```

Start the optional profile:

```bash
docker compose --profile mail up --build -d
```

Inspect messages at `http://localhost:8025`. Treat invitation and reset links as credentials. Do not share mail screenshots containing links. For external delivery, use an authorized SMTP transport and sender; do not expose Mailpit publicly.

## Identity acceptance checks

- Session and JWT sign-in resolve the same local user.
- Each linked OIDC provider resolves the same local ID and permissions.
- An unlinked subject or cancelled callback does not grant access.
- Suspended and disabled users cannot authenticate or continue protected sessions.
- Removing a linked provider does not remove the last required local credential.
- Invitations and resets cannot be replayed after successful redemption.

See [Security](SECURITY.md) for credential lifetimes and [Testing](TESTING.md) for the verification plan.

For application-level TOTP enrollment, challenges, recovery, deployment settings and test commands, see [Two-factor authentication](TWO_FACTOR_AUTH.md).
