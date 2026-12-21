import { Router } from "express";
import platformAPIClient from "../services/platformAPIClient";
import env from "../environments";

const signInAttempts = new Map<string, { count: number; resetAt: number }>();
const SIGNIN_WINDOW_MS = 15 * 60 * 1000;
const SIGNIN_MAX_ATTEMPTS = 8;

function publicUser(user: any) {
  return { _id: user._id, uid: String(user.uid), username: String(user.username), roles: Array.isArray(user.roles) ? user.roles : [] };
}
function regenerateSession(req: any): Promise<void> {
  return new Promise((resolve, reject) => req.session.regenerate((error: Error | null) => error ? reject(error) : resolve()));
}

export default function mountUserEndpoints(router: Router) {
  router.get("/me", async (req, res) => {
    const user = req.session.currentUser;
    if (!user?.uid || !user?.username) return res.status(401).json({ error: "not_authenticated", message: "Please sign in with Pi" });
    return res.status(200).json({ user: { uid: user.uid, username: user.username, roles: Array.isArray(user.roles) ? user.roles : [] } });
  });

  router.post("/signin", async (req, res) => {
    const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    const ip = forwarded || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const attempt = signInAttempts.get(ip);
    if (attempt && attempt.resetAt > now && attempt.count >= SIGNIN_MAX_ATTEMPTS) {
      res.setHeader("Retry-After", String(Math.ceil((attempt.resetAt - now) / 1000)));
      return res.status(429).json({ error: "too_many_attempts", message: "Too many sign-in attempts. Please wait 15 minutes." });
    }
    if (!attempt || attempt.resetAt <= now) signInAttempts.set(ip, { count: 1, resetAt: now + SIGNIN_WINDOW_MS });
    else attempt.count += 1;

    const auth = req.body?.authResult;
    const userCollection = req.app.locals.userCollection;
    if (!auth?.accessToken || !auth?.user?.uid) return res.status(400).json({ error: "invalid_auth", message: "Missing Pi sign-in details" });
    if (!userCollection) return res.status(503).json({ error: "service_unavailable", message: "Database not ready" });

    let verifiedUser: any;
    try {
      const response = await platformAPIClient.get("/v2/me", { headers: { Authorization: `Bearer ${auth.accessToken}` } });
      verifiedUser = response.data;
    } catch {
      console.warn("Pi access-token verification failed.");
      return res.status(401).json({ error: "invalid_token", message: "Invalid access token" });
    }
    if (!verifiedUser?.uid || verifiedUser.uid !== auth.user.uid || !verifiedUser?.username) {
      return res.status(401).json({ error: "identity_mismatch", message: "Pi account verification failed" });
    }

    const isAdmin = Boolean(env.admin_pi_username) && verifiedUser.username.toLowerCase() === env.admin_pi_username.toLowerCase();
    const roles = isAdmin ? ["admin"] : [];
    try {
      let currentUser = await userCollection.findOne({ uid: verifiedUser.uid });
      if (currentUser) {
        await userCollection.updateOne({ _id: currentUser._id }, { $set: { username: verifiedUser.username, roles }, $unset: { accessToken: "" } });
        currentUser = await userCollection.findOne({ _id: currentUser._id });
      } else {
        const result = await userCollection.insertOne({ username: verifiedUser.username, uid: verifiedUser.uid, roles, createdAt: new Date() });
        currentUser = await userCollection.findOne({ _id: result.insertedId });
      }
      if (!currentUser) return res.status(500).json({ error: "user_not_found", message: "Could not retrieve signed-in user" });
      await regenerateSession(req);
      req.session.currentUser = publicUser(currentUser);
      await new Promise<void>((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
      signInAttempts.delete(ip);
      return res.status(200).json({ message: "User signed in", user: { uid: currentUser.uid, username: currentUser.username, roles: Array.isArray(currentUser.roles) ? currentUser.roles : [] } });
    } catch {
      console.error("Sign-in session or account update failed.");
      return res.status(500).json({ error: "internal_error", message: "Failed to sign in" });
    }
  });

  router.post("/signout", async (req, res) => {
    req.session.destroy((error) => {
      if (error) return res.status(500).json({ error: "signout_failed", message: "Could not end session" });
      res.clearCookie("connect.sid", { httpOnly: true, secure: true, sameSite: "none", path: "/" });
      return res.status(200).json({ message: "User signed out" });
    });
  });
}
