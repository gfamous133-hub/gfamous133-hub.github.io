import { Router } from "express";

export default function mountMarketplacePresenceEndpoints(router: Router) {
  router.post("/heartbeat", async (req, res) => {
    try {
      const user = req.session?.currentUser;
      if (!user) return res.status(401).json({ error: "Please sign in first" });
      const collection = req.app.locals.marketplacePresenceCollection;
      if (!collection) return res.status(503).json({ error: "Presence service unavailable" });
      const now = new Date();
      await collection.updateOne({ uid: user.uid }, { $set: { uid: user.uid, username: user.username, lastSeenAt: now } }, { upsert: true });
      return res.status(200).json({ online: true, lastSeenAt: now });
    } catch (error) {
      console.error("Marketplace presence heartbeat failed:", error);
      return res.status(500).json({ error: "Could not update online status" });
    }
  });

  router.get("/:uid", async (req, res) => {
    try {
      const uid = String(req.params.uid || "");
      if (!uid || uid.length > 128) return res.status(400).json({ error: "Invalid user ID" });
      const collection = req.app.locals.marketplacePresenceCollection;
      if (!collection) return res.status(503).json({ error: "Presence service unavailable" });
      const record = await collection.findOne({ uid });
      const lastSeenAt = record?.lastSeenAt ? new Date(record.lastSeenAt) : null;
      const online = !!lastSeenAt && Date.now() - lastSeenAt.getTime() <= 90000;
      return res.status(200).json({ online, lastSeenAt });
    } catch (error) {
      console.error("Marketplace presence lookup failed:", error);
      return res.status(500).json({ error: "Could not load online status" });
    }
  });
}
