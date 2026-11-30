# Contributing

[Return to README](README.md)

Use an isolated local environment and synthetic data. Before making changes, review the [architecture](docs/ARCHITECTURE.md), [security model](docs/SECURITY.md) and [testing guide](docs/TESTING.md).

## Development conventions

- Keep financial values in integer minor units and preserve transaction boundaries.
- Enforce permissions and resource ownership in the API; UI gating is not a security boundary.
- Resolve reviewers from the authenticated internal user. Do not weaken separation of duties or reserved role rules.
- Preserve historical transaction, risk and audit records. Add migrations rather than rewriting existing history.
- Avoid logging credentials, session cookies, access tokens, reset links or private keys.
- Use small focused commits and document behavior or configuration changes.

## Review process

Create a branch from the intended base, keep the change focused and include tests for positive and negative behavior. Run the relevant backend, frontend and integration checks before opening a pull request. Include reproduction steps, test outcomes (including skipped checks), migration/rollback notes when applicable, and UI evidence for visible changes.

Do not include real personal or financial information, `.env`, database dumps, or test artifacts containing credentials. Report vulnerabilities privately according to [SECURITY.md](SECURITY.md).
