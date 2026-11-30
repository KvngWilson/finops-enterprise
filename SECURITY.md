# Security policy

FinOps Enterprise is a development reference implementation for a fictional financial environment. No production security certification or support SLA is claimed. Use synthetic data and isolated test accounts only.

## Reporting a vulnerability

If GitHub private vulnerability reporting is enabled, use the repository's Security tab to submit a confidential report. Otherwise, contact the maintainer privately through an available contact method before opening a public issue. Do not post credentials, real customer information, exploit details involving live systems or sensitive logs in a public issue.

Include the affected commit or version, component, prerequisites, concise reproduction steps using synthetic data, expected and actual behavior, and potential impact. Redact credential material and unnecessary identifiers. Allow time for investigation before public disclosure; no fixed response deadline is promised.

## Security design and deployment limits

See [Security architecture](docs/SECURITY.md) for the implemented controls and [Roadmap](docs/ROADMAP.md) for outstanding hardening. Local HTTP, Keycloak development mode and unauthenticated MongoDB are not suitable for public deployment. Do not test against systems without authorization.
