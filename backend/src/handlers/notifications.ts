import { Router } from "express";
import platformAPIClient from "../services/platformAPIClient";

export default function mountNotificationEndpoints(router: Router) {
  router.post("/send", async (req, res) => {
    try {
      const currentUser = req.session?.currentUser;
      if (!currentUser?.uid) {
        return res.status(401).json({ error: "Please sign in first" });
      }

      const incoming = req.body?.notifications;
      if (!Array.isArray(incoming) || incoming.length === 0 || incoming.length > 5) {
        return res.status(400).json({ error: "Provide between 1 and 5 notifications" });
      }

      // A signed-in Pioneer may only send an in-app notification to their own
      // Pi UID through this self-test endpoint. Never expose the server API key
      // as a general notification relay.
      const notifications = [];
      for (const item of incoming) {
        const title = String(item?.title || "").trim();
        const body = String(item?.body || "").trim();
        const userUid = String(item?.user_uid || "");
        const subroute = String(item?.subroute || "/shop");
        if (!title || title.length > 80 || !body || body.length > 240 ||
            userUid !== currentUser.uid || !/^\/(shop|orders|security)(\?.*)?$/.test(subroute)) {
          return res.status(400).json({ error: "Notification fields are invalid or recipient is not the signed-in user" });
        }
        notifications.push({ title, body, user_uid: currentUser.uid, subroute });
      }

      const response = await platformAPIClient.post(
        "/v2/in_app_notifications/notify",
        { notifications }
      );
      return res.status(200).json(response.data);
    } catch (err: any) {
      const status = err?.response?.status || 500;
      const data = err?.response?.data || { message: "Failed to send notifications" };
      return res.status(status).json(data);
    }
  });
}
