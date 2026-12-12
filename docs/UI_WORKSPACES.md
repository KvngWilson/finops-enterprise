# UI workspaces and visual acceptance

The workspace UI follows the navy, blue, gold and light-canvas visual language of the FinOps reference designs. It is a functional interpretation using existing API contracts, not a pixel-identical reproduction.

## Workspace behavior

- Operations: actual summary metrics, current transaction status counts, compact record directories, vertical filters, and previews of the selected record on the current page. Directory totals use the server's matching-record total; status counts are explicitly page-scoped.
- Creation: client registration groups basic, business and contact information before review. Account creation groups client/type and currency/balance before review. Transfer creation provides details, an explanation of server-side assessment and a final confirmation. Back navigation retains controlled draft values; submission still uses the existing typed commands. All authoritative validation, ownership and idempotency checks remain on the backend.
- Risk and approvals: returned dashboard counts, selected assessment details, draft policy review, case context, queue filters, workflow stage and decision history. Approval routing versions are viewable but not editable. Mandatory reviewer stages are enforced server-side.
- Identity: user creation and invitation have information, role access, authentication and review steps. Initial passwords are not displayed in summaries. Permission search filters the role editor without dropping selected permissions. MFA is still handled by the existing authentication and enrollment flow.
- Reporting: charts are labelled according to the actual grouping and count returned by the API. CSV schema, branded filenames and PDF branding remain unchanged.

## Reference-design gaps

The following features require additional domain/API work or richer presentation and are not implemented by this UX series:

| Feature             | Remaining work                                                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client profiles     | Additional legal/business metadata, multiple contacts, compliance evidence, documents and activity feeds.                                                   |
| Account management  | Account edit commands, configurable account settings, documents, and accurate historical balance analytics.                                                 |
| Transfers           | Server-authorized advisory risk preview, secure document upload/storage, document authorization and scanning, full audit timeline.                          |
| Dashboard and risk  | Combined volume/risk trends, heatmaps, risk alerts, historical analytics, richer dedicated views and drill-downs.                                           |
| Approval management | Versioned approval-policy and workflow writes, assignments, conditions, notification and SLA controls. Existing fixed stage contracts must not be bypassed. |
| Identity and access | Dedicated per-user sessions/provider/audit tabs and configurable authentication/access policies; current security workspace retains supported operations.   |
| Reporting           | Cash-flow-specific series and other report-specific analytics beyond existing counts/distributions.                                                         |
| Visual acceptance   | Full reference-screen comparison, approved screenshot baselines, accessibility audit and responsive verification on target devices.                         |

Do not display editable fields for unsupported APIs. For future workflow configuration, retain minimum review stages, distinct reviewers, authorization, auditing and transaction safety. Introduce backend features with their own integration tests before adding interactive controls.

## Visual regression

The separate Playwright config runs a local-only Next.js fixture server at `127.0.0.1:3211`. It intercepts API calls with deterministic synthetic records in browser tests, never changing production authentication or performing writes. There are desktop and mobile projects for the dashboard, three operational directories and the client review workflow (five capture states per viewport). This is initial visual coverage, not a complete reference-screen suite.

From `frontend/`, install the locked dependencies and Chromium. On an approved local machine or isolated runner, generate **candidate** snapshots:

```bash
npm ci
npx playwright install chromium
npm run test:visual -- --update-snapshots
```

Inspect all candidate images against the reference designs before committing the approved snapshots. Then run `npm run test:visual` without update flags to check for regressions. Keep browser, operating system, viewport and fonts consistent with the baseline environment. The default authenticated CI regression is unchanged; visual tests are opt-in until snapshots are approved.

## Portfolio gallery

Use a disposable synthetic-data deployment. Remove or archive stale captures before collecting fresh images; never publish actual customer or credential data. Run `npm run screenshots -- --workers=1`, then `npm run gallery` from `frontend/`. Open `screenshots/index.html` to review the local gallery. Only known capture prefixes are included; the script never publishes files. Inspect every screenshot, omit sensitive images, and select representative captures for portfolio publication. A gallery does not establish visual acceptance.
