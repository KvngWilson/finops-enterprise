import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  base32,
  decodeBase32,
  totp,
  matchingCounter,
  newTotpSecret,
  encryptSecret,
  decryptSecret,
  newRecoveryCodes,
  recoveryHash,
  provisioningUri,
  validAuthVersion,
} from "../src/security/mfa.js";

test("RFC 6238 SHA-1 test vectors (six-digit truncation)", () => {
  const seed = base32(Buffer.from("12345678901234567890"));
  for (const [seconds, expected] of [
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ]) {
    assert.equal(totp(seed, Math.floor(seconds / 30)), expected);
  }
  const bytes = randomBytes(20);
  assert.deepEqual(decodeBase32(base32(bytes)), bytes);
});
test("TOTP tolerates one step of skew, rejects replay, malformed and stale codes", () => {
  const seed = newTotpSecret(),
    counter = 1234567,
    time = counter * 30000;
  assert.equal(matchingCounter(seed, totp(seed, counter), time), counter);
  assert.equal(
    matchingCounter(seed, totp(seed, counter - 1), time),
    counter - 1,
  );
  assert.equal(
    matchingCounter(seed, totp(seed, counter + 1), time),
    counter + 1,
  );
  assert.equal(matchingCounter(seed, totp(seed, counter), time, counter), null);
  assert.equal(matchingCounter(seed, "x12345", time), null);
  // Reject all counters in the allowed window when the replay watermark is ahead.
  assert.equal(
    matchingCounter(seed, totp(seed, counter), time, counter + 1),
    null,
  );
});
test("AES-GCM encryption is randomized, authenticated and bound to user", () => {
  process.env.MFA_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  const seed = newTotpSecret(),
    encrypted = encryptSecret(seed, "user1");
  assert.notEqual(encrypted, encryptSecret(seed, "user1"));
  assert.ok(!encrypted.includes(seed));
  assert.equal(decryptSecret(encrypted, "user1"), seed);
  assert.throws(() => decryptSecret(encrypted, "user2"));
  const parts = encrypted.split(".");
  const tag = Buffer.from(parts[1], "base64url");
  tag[0] ^= 1;
  parts[1] = tag.toString("base64url");
  assert.throws(() => decryptSecret(parts.join("."), "user1"));
  delete process.env.MFA_ENCRYPTION_KEY;
  assert.throws(() => encryptSecret(seed, "user1"), {
    code: "MFA_KEY_UNAVAILABLE",
  });
});
test("recovery codes are unique 128-bit values, normalized and hashed", () => {
  const codes = newRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const code of codes) {
    assert.match(code, /^[a-f0-9]{8}(-[a-f0-9]{8}){3}$/);
    assert.equal(
      recoveryHash(code),
      recoveryHash(code.toUpperCase().replaceAll("-", "")),
    );
    assert.match(recoveryHash(code), /^[a-f0-9]{64}$/);
    assert.notEqual(recoveryHash(code), code);
  }
  assert.equal(recoveryHash("123456"), null);
});
test("existing users remain compatible, enrolled users require verified matching revision", () => {
  assert.equal(validAuthVersion({}, {}), true);
  assert.equal(validAuthVersion({ mfa: {} }, {}), false);
  assert.equal(
    validAuthVersion(
      { mfa: {}, authVersion: "v2" },
      { mfaVerified: true, authVersion: "v1" },
    ),
    false,
  );
  assert.equal(
    validAuthVersion(
      { mfa: {}, authVersion: "v2" },
      { mfaVerified: true, authVersion: "v2" },
    ),
    true,
  );
  assert.equal(
    validAuthVersion(
      { authVersion: "v3" },
      { mfaVerified: true, authVersion: "v2" },
    ),
    false,
  );
});
test("authenticator provisioning URI uses six digits, SHA-1 and thirty seconds", () => {
  const seed = newTotpSecret(),
    uri = new URL(provisioningUri(seed, "test+alias@example.com"));
  assert.equal(uri.protocol, "otpauth:");
  assert.equal(uri.hostname, "totp");
  assert.equal(uri.searchParams.get("secret"), seed);
  assert.equal(uri.searchParams.get("issuer"), "FinOps Enterprise");
  assert.equal(uri.searchParams.get("digits"), "6");
  assert.equal(uri.searchParams.get("period"), "30");
});
