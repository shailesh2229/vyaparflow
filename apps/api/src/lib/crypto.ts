import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

export const newToken = () => randomBytes(32).toString("base64url");
/** Only hashes of session, reset and invite tokens are stored, so a leaked table can't be used to sign in. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const hashPassword = (p: string) => hash(p, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
export const checkPassword = (h: string, p: string) => verify(h, p).catch(() => false);
export const sign = (body: string | Buffer, secret: string) => createHmac("sha256", secret).update(body).digest("hex");
export function signatureMatches(body: Buffer, secret: string, given: string) {
  const a = Buffer.from(sign(body, secret)), b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
