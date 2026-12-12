# Enterprise extensions

Startup adds indexes and updates reserved role permissions. Preserve the database volumes and the MFA encryption key across upgrades. These features require no new application dependencies.

| Question                                                               | Guide                                                                                 |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Which fields, endpoints and permissions apply?                         | [API contracts](API.md#additional-endpoint-contracts)                                 |
| What happens when an approval expires or a risk alert is acknowledged? | [Approval, evidence and risk rules](ARCHITECTURE.md#approval-evidence-and-risk-rules) |
| Can a user disable a required factor?                                  | [MFA policy](IDENTITY.md#administrator-mfa-policy)                                    |
| How do internal transfers affect net cash flow?                        | [Cash flow calculation](INTEGRATIONS_AND_REPORTING.md#cash-flow-calculation)          |
| How do I verify the changes?                                           | [Acceptance tests](TESTING.md#extension-acceptance)                                   |
