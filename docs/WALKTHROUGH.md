# Product walkthrough

[Return to README](../README.md)

This scenario demonstrates financial consistency and identity-aware governance in a fictional bank. Use only synthetic records. Start with the [deployment guide](DEPLOYMENT.md), then configure the [identity providers](IDENTITY.md).

## Prepare a test environment

- Sign in as the application administrator. Create separate Manager, Operations Reviewer, Senior Reviewer, Compliance Reviewer, Risk Analyst, Auditor and Customer accounts.
- Associate the customer with an existing client record; create or choose two active CAD accounts owned by that customer, with a sufficient source balance.
- Use separate browser profiles or sign out between users. A role selector or historical reviewer label is not proof of authentication.

## Scenario 1 — ordinary transfer

Sign in as the customer, inspect own accounts and initiate a low-risk transfer. Confirm the pending state and unchanged balances. Sign in as Manager, process the eligible transfer and confirm Completed and the expected debit/credit. Repeat processing to verify the balance does not change again. Try accessing an unrelated customer's account as the original customer: the API should deny the request.

## Scenario 2 — risk-gated transfer

For the default policy, a CAD 120,000 transfer from a CAD 1,000,000 account with clean recent activity is an illustrative high-risk case (expected score 60; actual score depends on policy and evidence). Confirm the assessment and review stages before processing.

1. Attempt execution before approval; expect denial.
2. Sign in as Operations Reviewer and complete stage 1.
3. Attempt stage 2 with the same reviewer; expect denial.
4. Sign in as Senior Reviewer and complete stage 2.
5. Sign in as Manager and process the transfer.
6. Inspect the historical decisions, assessment and financial outcome.

For critical risk, verify Senior Reviewer followed by Compliance Reviewer. If testing a multi-role reviewer, confirm the same identity cannot complete both stages. A rejection must not change balances. A Manager or System Administrator without a separate reviewer role must not approve.

## Scenario 3 — identity lifecycle

| Action                                              | Expected outcome                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------- |
| Session login and page refresh                      | Identity retained until expiry or revocation                           |
| Session logout and old-cookie replay                | Protected access denied                                                |
| JWT login and refresh                               | Short-lived access token and rotated refresh credential                |
| Expired access token                                | 401                                                                    |
| Replay used refresh credential                      | Family revoked; further use denied                                     |
| Link Keycloak or Google to an authenticated account | Same internal ID and existing roles on subsequent sign-in              |
| Attempt unlinked provider login                     | Denied                                                                 |
| Suspend an active user                              | Existing credentials cannot continue accessing protected functionality |
| Revoke a session                                    | Revoked credential becomes unusable                                    |
| Attempt unauthorized role assignment                | 403                                                                    |

## Scenario 4 — audit and reliability

Create both successful and failed login events, revoke a session and modify a test user's roles. Sign in as Auditor and inspect relevant history. Confirm there are no audit mutation operations and that an Auditor cannot modify financial records. Assign a risk case to an analyst and verify another analyst cannot manage it. Restart the Compose stack without removing volumes and verify records remain available.

## Suggested screenshot gallery

Capture real UI views after the stack is running: management dashboard, customer accounts, transaction history/detail, risk assessment, approval queue, sign-in, user management, permission matrix, session management and security audit. Include captions describing which authenticated role is shown. Use `npm run screenshots` in `frontend/` as a starting point, then review and select representative captures. Do not publish mockups as working UI or expose secrets in screenshots.

Record actual outcomes rather than assuming expected results are observed. See [Testing](TESTING.md).
