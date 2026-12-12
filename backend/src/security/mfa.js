import {
  randomBytes,
  createHmac,
  createCipheriv,
  createDecipheriv,
  timingSafeEqual,
} from "node:crypto";
import { digest } from "./crypto.js";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(bytes) {
  let bits = 0,
    value = 0,
    result = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += alphabet[(value >>> (bits -= 5)) & 31];
    }
  }
  if (bits) result += alphabet[(value << (5 - bits)) & 31];
  return result;
}
export function decodeBase32(text) {
  if (typeof text !== "string" || !/^[A-Z2-7]+$/.test(text))
    throw Error("Invalid base32");
  let bits = 0,
    value = 0;
  const bytes = [];
  for (const char of text) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) bytes.push((value >>> (bits -= 8)) & 255);
  }
  return Buffer.from(bytes);
}
export const newTotpSecret = () => base32(randomBytes(20));
export function totp(secret, counter) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", decodeBase32(secret)).update(message).digest();
  const offset = h[h.length - 1] & 15;
  return String((h.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(
    6,
    "0",
  );
}
export function matchingCounter(secret, code, time = Date.now(), last = -1) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const current = Math.floor(time / 30000);
  for (const counter of [current, current - 1, current + 1]) {
    if (
      counter > last &&
      counter >= 0 &&
      timingSafeEqual(Buffer.from(totp(secret, counter)), Buffer.from(code))
    )
      return counter;
  }
  return null;
}
export function encryptionKey() {
  const value = process.env.MFA_ENCRYPTION_KEY || "";
  if (!/^[a-fA-F0-9]{64}$/.test(value))
    throw Object.assign(Error("2FA encryption key unavailable"), {
      code: "MFA_KEY_UNAVAILABLE",
      status: 503,
    });
  return Buffer.from(value, "hex");
}
export function encryptSecret(secret, userId) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(`finops:totp:${userId}`));
  const encrypted = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), encrypted]
    .map((b) => b.toString("base64url"))
    .join(".");
}
export function decryptSecret(value, userId) {
  const [iv, tag, data] = value
    .split(".")
    .map((x) => Buffer.from(x, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAAD(Buffer.from(`finops:totp:${userId}`));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString(
    "utf8",
  );
}
export function recoveryHash(code) {
  if (
    typeof code !== "string" ||
    !/^[a-fA-F0-9]{32}$/.test(code.replaceAll("-", "").trim())
  )
    return null;
  return digest(code.replaceAll("-", "").trim().toLowerCase());
}
export function newRecoveryCodes() {
  return Array.from({ length: 10 }, () =>
    randomBytes(16).toString("hex").match(/.{8}/g).join("-"),
  );
}
export function provisioningUri(secret, email) {
  return `otpauth://totp/${encodeURIComponent("FinOps Enterprise:" + email)}?${new URLSearchParams({ secret, issuer: "FinOps Enterprise", algorithm: "SHA1", digits: "6", period: "30" })}`;
}
export const authVersion = (user) => user.authVersion ?? null;
export const validAuthVersion = (user, registry) =>
  authVersion(user) === (registry.authVersion ?? null) &&
  (!user.mfaRequired || !!user.mfa) &&
  (!user.mfa || registry.mfaVerified === true);
