# Engineering roadmap

[Return to README](../README.md)

The existing implementation is a development reference. The following work is proposed, not represented as shipped or verified.

| Priority | Workstream | Completion criterion |
| --- | --- | --- |
| P0 | Compose correction | Configuration validates; stack starts; migration completes |
| P0 | Full-stack verification | Backend integration, frontend build and browser suites execute successfully |
| P0 | Identity provider validation | Live Keycloak and Google linking/sign-in plus negative cases verified |
| P1 | Credential and transport hardening | TLS, authenticated MongoDB, restricted DB principals, managed secrets and key rotation |
| P1 | Audit integrity | Restricted database writes, independent retention and reliable event export |
| P1 | Financial resilience | Tested backup/restore, recovery exercises, failure injection and concurrency coverage |
| P1 | Security assurance | Threat model, dependency scanning, rate-limit design, CSRF coverage and authorization regression tests |
| P2 | Observability | Structured redacted logs, health/readiness signals, metrics and operational alerts |
| P2 | Code maintainability | Separate security controllers, services, repositories and policy middleware |
| P2 | API usability | Generated OpenAPI contract and automated schema/contract checks |
| P2 | Portfolio evidence | Verified CI badge, real screenshots, concise architecture and feature demonstration |
| P3 | Organizational scope | Tenant/organization model and audited scoped staff access, if required by product direction |

Do not deploy with real financial or personal data until the relevant controls are implemented and independently evaluated. A single-node development deployment is not a high-availability architecture.
