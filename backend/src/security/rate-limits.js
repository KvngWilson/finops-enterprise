import rateLimit from "express-rate-limit";

// Keep credential attempts, MFA and recovery in the existing shared budget.
// Browser session restoration must not consume that credential budget.
export function createAuthLimiters() {
  function limiter(code, message) {
    return rateLimit({
      windowMs: 60_000,
      limit: 15,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: { code, message } },
    });
  }
  return {
    credential: limiter(
      "AUTH_RATE_LIMIT",
      "Too many authentication requests. Try again later.",
    ),
    refresh: limiter(
      "REFRESH_RATE_LIMIT",
      "Too many token refresh requests. Try again later.",
    ),
  };
}
