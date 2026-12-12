# Security architecture and authorization

[Return to README](../README.md)

## Trust model

External identity providers establish identity; the application determines access. Every supported sign-in method resolves an internal user and checks current account status. The API, rather than browser navigation, is the authoritative enforcement point. Internal statuses are Pending, Active, Suspended and Disabled; only active accounts should access protected functionality.

## Credential lifecycle

| Control                 | Design                                                                                             |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| Passwords               | Salted scrypt hashes; 12–128 character policy                                                      |
| Browser sessions        | MongoDB-backed Express session store; session identifier regenerated on login                      |
| Session expiry          | 30-minute inactivity limit, eight-hour absolute limit                                              |
| Cookie attributes       | HttpOnly, SameSite Lax, Secure when HTTPS is configured                                            |
| CSRF                    | Session-bound token required for session-authenticated mutations                                   |
| API access tokens       | RS256, 15-minute lifetime, issuer `finops`, audience `finops-api`                                  |
| Refresh credentials     | Opaque, hashed in MongoDB, seven-day family lifetime; HttpOnly browser cookie                      |
| Rotation and revocation | Transactional refresh rotation; replay revokes the family; current user status checked on requests |
| Provider authentication | OIDC authorization code with PKCE S256, state and nonce; token claims and signature checked        |
| Provider linking        | Authenticated internal account plus provider proof; uniqueness by provider and subject             |
| Recovery credentials    | Hashed, one-time reset and invitation tokens; 30-minute reset and 24-hour invitation expiry        |

Access tokens are kept in browser memory rather than persistent browser storage. A reset or password change revokes active application credentials. Application logout is distinct from external provider logout. Verify actual cookie attributes and revocation with integration tests, particularly when changing proxy or origin configuration.

## Role and resource policy

| Role                 | Principal responsibilities                                                                                              |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| System Administrator | User and role management, dashboard, client/account administration, risk policy management, risk case assignment, audit |
| Manager              | Operational dashboard, staff read access, transfer execution and audit                                                  |
| Operations Reviewer  | Staff read access, medium decisions, high stage 1, escalation                                                           |
| Senior Reviewer      | Staff read access, high stage 2, critical stage 1, escalation                                                           |
| Compliance Reviewer  | Staff read access, critical stage 2 and audit                                                                           |
| Risk Analyst         | Staff read access, assigned case management and audit                                                                   |
| Auditor              | Authorized staff and audit reads; no financial mutations                                                                |
| Customer             | Own accounts and transactions; permitted transfer initiation                                                            |

Staff reads include client, account, transaction, risk and review records within the modeled bank. Customer access is scoped to the linked client identity. Risk Analysts can manage only cases assigned to them. Customer roles cannot be combined with staff roles. All active users have access to their own profile and credential management.

System role definitions are protected. Custom roles may be configured with eligible permissions, but identity administration, ownership grants, approval-stage decisions and protected policy operations remain reserved. See `backend/src/security/policy.js` for the permission catalog and stage mapping.

| Permission group                | ADM | MGR | OPS | SEN | CMP | RSK | AUD | CUS |
| ------------------------------- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| User and role administration    |  ✓  |  —  |  —  |  —  |  —  |  —  |  —  |  —  |
| Management dashboard            |  ✓  |  ✓  |  —  |  —  |  —  |  —  |  —  |  —  |
| Staff financial reads           |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  —  |
| Own accounts and transfers      |  —  |  —  |  —  |  —  |  —  |  —  |  —  |  ✓  |
| Transfer initiation             |  —  |  —  |  —  |  —  |  —  |  —  |  —  |  ✓  |
| Transfer execution              |  —  |  ✓  |  —  |  —  |  —  |  —  |  —  |  —  |
| Medium / high stage 1           |  —  |  —  |  ✓  |  —  |  —  |  —  |  —  |  —  |
| High stage 2 / critical stage 1 |  —  |  —  |  —  |  ✓  |  —  |  —  |  —  |  —  |
| Critical stage 2                |  —  |  —  |  —  |  —  |  ✓  |  —  |  —  |  —  |
| Assign risk cases               |  ✓  |  —  |  —  |  —  |  —  |  —  |  —  |  —  |
| Manage assigned cases           |  —  |  —  |  —  |  —  |  —  |  ✓  |  —  |  —  |
| Audit reads                     |  ✓  |  ✓  |  —  |  —  |  ✓  |  ✓  |  ✓  |  —  |

These are principal predefined grants, not a substitute for ownership and workflow checks. Administrator and Manager titles do not confer approval rights. Multiple explicitly assigned reviewer roles do not permit the same user to decide multiple stages of the same workflow.

## Security event history

The audit service records login outcomes, logout, revocation, credential changes, account status updates, role and permission changes, forbidden requests and provider association activity. Events include actor, provider, result, timestamp and relevant metadata. They are readable only by permitted roles; there are no application API operations to update or delete them.

Append-only application behavior does not prevent privileged database tampering. The current deployment does not provide independent immutable storage, external log shipping or a production key vault.

## Threats and verification

| Threat                         | Control to verify                                                                       |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| Cross-customer record access   | Ownership enforcement on lists, detail routes and transfer creation                     |
| Privilege escalation           | Role mutation checks, reserved permission enforcement and direct API tests              |
| Session fixation or theft      | Regeneration, cookie attributes, expiry, server-side revocation                         |
| CSRF                           | Reject missing or invalid session mutation token; verify refresh/logout origin handling |
| Refresh replay                 | Revoke family after reuse; test concurrent refresh attempts                             |
| Provider account takeover      | State, nonce, PKCE, subject uniqueness and authenticated linking                        |
| Approval bypass                | Stage permission, distinct reviewer identity and execution gate                         |
| Duplicate financial processing | Idempotency, transactional writes and terminal replay                                   |

## Current security boundary

The present local configuration lacks production TLS, authenticated MongoDB, external secret/key custody, independent audit retention and tenant segmentation. Staff visibility is bank-wide. Signing keys and session secrets persist in a private application collection. Distributed rate limiting, key rotation, backup/restore and a formal threat model remain production-hardening work. See [Roadmap](ROADMAP.md) and [Security reporting](../SECURITY.md).

For application-level TOTP enrollment, challenges, recovery, deployment settings and test commands, see [Two-factor authentication](IDENTITY.md#two-factor-authentication-2fa).
