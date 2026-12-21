import { Router } from "express";
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "crypto";
import platformAPIClient from "../services/platformAPIClient";
import env from "../environments";
import { writeSecurityEvent } from "../services/auditLog";

const signInAttempts = new Map<string, { count: number; resetAt: number }>();
const challengeAttempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

function publicUser(user: any) {
  return { _id: user._id, uid: String(user.uid), username: String(user.username), roles: Array.isArray(user.roles) ? user.roles : [] };
}
function regenerateSession(req: any): Promise<void> {
  return new Promise((resolve, reject) => req.session.regenerate((error: Error | null) => error ? reject(error) : resolve()));
}
function saveSession(req: any): Promise<void> {
  return new Promise((resolve, reject) => req.session.save((error: Error | null) => error ? reject(error) : resolve()));
}
function encryptionKey(): Buffer {
  const raw = process.env.TOTP_ENCRYPTION_KEY || "";
  if (/^[a-fA-F0-9]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  if (!env.session_secret || env.session_secret === "This is my session secret") throw new Error("A secure SESSION_SECRET is required to protect 2FA secrets");
  return Buffer.from(hkdfSync("sha256", env.session_secret, "gfamous-mineral-market", "totp-encryption-v1", 32));
}
function encryptSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}
function decryptSecret(payload: string): string {
  const [ivText, tagText, dataText] = payload.split(".");
  if (!ivText || !tagText || !dataText) throw new Error("Invalid encrypted TOTP secret");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataText, "base64url")), decipher.final()]).toString("utf8");
}
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Encode(input: Buffer): string {
  let bits = 0, value = 0, output = "";
  for (let i = 0; i < input.length; i++) {
    value = (value << 8) | input[i]; bits += 8;
    while (bits >= 5) { output += BASE32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31];
  return output;
}
function base32Decode(input: string): Buffer {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const char of input.replace(/=+$/g, "").toUpperCase()) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("Invalid Base32 secret");
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function totp(secret: string, counter: number): string {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = ((digest[offset] & 127) << 24) | ((digest[offset + 1] & 255) << 16) | ((digest[offset + 2] & 255) << 8) | (digest[offset + 3] & 255);
  return String(binary % 1000000).padStart(6, "0");
}
function verifyTotp(secret: string, supplied: string): boolean {
  if (!/^\d{6}$/.test(supplied)) return false;
  const step = Math.floor(Date.now() / 30000);
  for (let drift = -1; drift <= 1; drift++) {
    const expected = Buffer.from(totp(secret, step + drift));
    const actual = Buffer.from(supplied);
    if (expected.length === actual.length && timingSafeEqual(expected, actual)) return true;
  }
  return false;
}
function codeHash(code: string): string {
  return createHmac("sha256", encryptionKey()).update(code).digest("hex");
}
function issueCodes(): string[] {
  return Array.from({ length: 10 }, () => randomBytes(5).toString("hex").toUpperCase());
}
function limited(map: Map<string, { count: number; resetAt: number }>, key: string, max = MAX_ATTEMPTS): number {
  const now = Date.now();
  const current = map.get(key);
  if (map.size > 10000) {
    map.forEach((entry, storedKey) => { if (entry.resetAt <= now) map.delete(storedKey); });
    while (map.size > 10000) map.delete(map.keys().next().value as string);
  }
  if (!current || current.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return 0;
  }
  current.count += 1;
  return current.count > max ? Math.ceil((current.resetAt - now) / 1000) : 0;
}
function requestIp(req: any): string {
  return String(req.ip || req.socket?.remoteAddress || "unknown");
}
function requireSignedIn(req: any, res: any): boolean {
  if (!req.session?.currentUser?.uid) { res.status(401).json({ error: "not_authenticated" }); return false; }
  return true;
}

export default function mountUserEndpoints(router: Router) {
  router.get("/me", async (req, res) => {
    const user = req.session.currentUser;
    if (!user?.uid || !user?.username) return res.status(401).json({ error: "not_authenticated", message: "Please sign in with Pi" });
    const record = await req.app.locals.userCollection.findOne({ uid: user.uid }, { projection: { twoFactorEnabled: 1 } });
    return res.status(200).json({ user: { uid: user.uid, username: user.username, roles: Array.isArray(user.roles) ? user.roles : [] }, security: { twoFactorEnabled: Boolean(record?.twoFactorEnabled) } });
  });

  router.post("/signin", async (req, res) => {
    const ip = requestIp(req);
    const retry = limited(signInAttempts, ip);
    if (retry) { res.setHeader("Retry-After", String(retry)); return res.status(429).json({ error: "too_many_attempts" }); }
    const auth = req.body?.authResult;
    const users = req.app.locals.userCollection;
    if (!auth?.accessToken || !auth?.user?.uid) return res.status(400).json({ error: "invalid_auth" });
    if (!users) return res.status(503).json({ error: "service_unavailable" });
    let verified: any;
    try {
      const response = await platformAPIClient.get("/v2/me", { headers: { Authorization: `Bearer ${auth.accessToken}` } });
      verified = response.data;
    } catch {
      await writeSecurityEvent(req, "pi_signin_failed", String(auth.user.uid), { reason: "token_verification_failed" });
      return res.status(401).json({ error: "invalid_token", message: "Pi sign-in could not be verified" });
    }
    if (!verified?.uid || verified.uid !== auth.user.uid || !verified?.username) return res.status(401).json({ error: "identity_mismatch" });
    const isAdmin = Boolean(env.admin_pi_username) && verified.username.toLowerCase() === env.admin_pi_username.toLowerCase();
    const roles = isAdmin ? ["admin"] : [];
    try {
      let account = await users.findOne({ uid: verified.uid });
      if (account) {
        await users.updateOne({ _id: account._id }, { $set: { username: verified.username, roles }, $unset: { accessToken: "" } });
        account = await users.findOne({ _id: account._id });
      } else {
        const inserted = await users.insertOne({ username: verified.username, uid: verified.uid, roles, createdAt: new Date() });
        account = await users.findOne({ _id: inserted.insertedId });
      }
      if (!account) return res.status(500).json({ error: "user_not_found" });
      await regenerateSession(req);
      if (account.twoFactorEnabled) {
        req.session.pendingTwoFactor = { uid: account.uid, username: account.username, roles: account.roles || [], expiresAt: Date.now() + CHALLENGE_TTL_MS };
        await saveSession(req);
        return res.status(200).json({ requiresTwoFactor: true, message: "Authenticator verification required" });
      }
      req.session.currentUser = publicUser(account);
      await saveSession(req);
      signInAttempts.delete(ip);
      return res.status(200).json({ message: "User signed in", user: { uid: account.uid, username: account.username, roles: account.roles || [] } });
    } catch (error) {
      console.error("Sign-in account/session update failed:", error);
      return res.status(500).json({ error: "internal_error" });
    }
  });

  router.post("/2fa/challenge", async (req, res) => {
    const pending = req.session.pendingTwoFactor;
    if (!pending?.uid || pending.expiresAt < Date.now()) return res.status(401).json({ error: "challenge_expired" });
    const retry = limited(challengeAttempts, requestIp(req) + ":" + pending.uid, 5);
    if (retry) { res.setHeader("Retry-After", String(retry)); return res.status(429).json({ error: "too_many_attempts" }); }
    try {
      const users = req.app.locals.userCollection;
      const account = await users.findOne({ uid: pending.uid, twoFactorEnabled: true });
      if (!account) return res.status(401).json({ error: "two_factor_not_enabled" });
      const supplied = String(req.body?.code || "").trim();
      let valid = false;
      if (/^\d{6}$/.test(supplied) && account.twoFactorSecret) valid = verifyTotp(decryptSecret(account.twoFactorSecret), supplied);
      if (!valid && /^[A-F0-9]{10}$/i.test(supplied) && Array.isArray(account.twoFactorRecoveryHashes)) {
        const hash = codeHash(supplied.toUpperCase());
        const index = account.twoFactorRecoveryHashes.indexOf(hash);
        if (index >= 0) {
          account.twoFactorRecoveryHashes.splice(index, 1);
          await users.updateOne({ _id: account._id }, { $set: { twoFactorRecoveryHashes: account.twoFactorRecoveryHashes } });
          valid = true;
        }
      }
      if (!valid) { await writeSecurityEvent(req, "two_factor_challenge_failed", pending.uid); return res.status(401).json({ error: "invalid_two_factor_code" }); }
      await regenerateSession(req);
      req.session.currentUser = publicUser(account);
      await saveSession(req);
      challengeAttempts.delete(requestIp(req) + ":" + pending.uid);
      return res.json({ verified: true, user: { uid: account.uid, username: account.username, roles: account.roles || [] } });
    } catch (error) {
      console.error("2FA challenge failed:", error);
      return res.status(503).json({ error: "two_factor_unavailable", message: "2FA is not configured correctly on the server" });
    }
  });

  router.post("/2fa/setup", async (req, res) => {
    if (!requireSignedIn(req, res)) return;
    const retry = limited(challengeAttempts, requestIp(req) + ":" + req.session.currentUser!.uid + ":setup", 3);
    if (retry) { res.setHeader("Retry-After", String(retry)); return res.status(429).json({ error: "too_many_attempts" }); }
    try {
      const secret = base32Encode(randomBytes(20));
      const encrypted = encryptSecret(secret);
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      await req.app.locals.userCollection.updateOne({ uid: req.session.currentUser!.uid }, { $set: { twoFactorPendingSecret: encrypted, twoFactorSetupExpiresAt: expiresAt } });
      await writeSecurityEvent(req, "two_factor_setup_started", req.session.currentUser!.uid);
      const label = encodeURIComponent(`GFAMOUS Mineral Market:${req.session.currentUser!.username}`);
      const issuer = encodeURIComponent("GFAMOUS Mineral Market");
      const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
      return res.json({ secret, otpauthUrl, expiresInSeconds: 600 });
    } catch (error) {
      console.error("2FA setup unavailable:", error);
      return res.status(503).json({ error: "two_factor_unavailable", message: "Check that the backend has a secure SESSION_SECRET or configure TOTP_ENCRYPTION_KEY" });
    }
  });

  router.post("/2fa/enable", async (req, res) => {
    if (!requireSignedIn(req, res)) return;
    const retry = limited(challengeAttempts, requestIp(req) + ":" + req.session.currentUser!.uid + ":enable", 5);
    if (retry) { res.setHeader("Retry-After", String(retry)); return res.status(429).json({ error: "too_many_attempts" }); }
    try {
      const users = req.app.locals.userCollection;
      const account = await users.findOne({ uid: req.session.currentUser!.uid });
      if (!account?.twoFactorPendingSecret || !account.twoFactorSetupExpiresAt || new Date(account.twoFactorSetupExpiresAt).getTime() < Date.now()) return res.status(400).json({ error: "setup_expired" });
      const secret = decryptSecret(account.twoFactorPendingSecret);
      if (!verifyTotp(secret, String(req.body?.code || ""))) return res.status(401).json({ error: "invalid_authenticator_code" });
      const recoveryCodes = issueCodes();
      await users.updateOne({ _id: account._id }, { $set: { twoFactorEnabled: true, twoFactorSecret: account.twoFactorPendingSecret, twoFactorRecoveryHashes: recoveryCodes.map(codeHash), twoFactorEnabledAt: new Date() }, $unset: { twoFactorPendingSecret: "", twoFactorSetupExpiresAt: "" } });
      await writeSecurityEvent(req, "two_factor_enabled", account.uid);
      return res.json({ enabled: true, recoveryCodes, warning: "Save these recovery codes offline. They are shown only once." });
    } catch (error) {
      console.error("2FA enable failed:", error);
      return res.status(503).json({ error: "two_factor_unavailable" });
    }
  });

  router.post("/2fa/disable", async (req, res) => {
    if (!requireSignedIn(req, res)) return;
    const retry = limited(challengeAttempts, requestIp(req) + ":" + req.session.currentUser!.uid + ":disable", 5);
    if (retry) { res.setHeader("Retry-After", String(retry)); return res.status(429).json({ error: "too_many_attempts" }); }
    try {
      const users = req.app.locals.userCollection;
      const account = await users.findOne({ uid: req.session.currentUser!.uid, twoFactorEnabled: true });
      if (!account?.twoFactorSecret || !verifyTotp(decryptSecret(account.twoFactorSecret), String(req.body?.code || ""))) return res.status(401).json({ error: "invalid_authenticator_code" });
      await users.updateOne({ _id: account._id }, { $set: { twoFactorEnabled: false }, $unset: { twoFactorSecret: "", twoFactorRecoveryHashes: "", twoFactorEnabledAt: "" } });
      await writeSecurityEvent(req, "two_factor_disabled", account.uid);
      return res.json({ disabled: true });
    } catch (error) {
      console.error("2FA disable failed:", error);
      return res.status(503).json({ error: "two_factor_unavailable" });
    }
  });

  router.post("/signout", async (req, res) => {
    req.session.destroy((error) => {
      if (error) return res.status(500).json({ error: "signout_failed" });
      res.clearCookie("connect.sid", { httpOnly: true, secure: true, sameSite: "none", path: "/" });
      return res.status(200).json({ message: "User signed out" });
    });
  });
}
