import { Router } from "express";
import { ObjectId } from "mongodb";
import type { UserData } from "../types/user";

type OrderStatus = "requested" | "accepted" | "rejected" | "cancelled" | "completed";

export default function mountMarketplaceOrderEndpoints(router: Router) {
  const isModerator = (user: UserData | null | undefined): boolean =>
    !!user && Array.isArray(user.roles) && user.roles.some((role) => ["core_team", "admin"].includes(role));

  const currentUser = (req: any): UserData | null => req.session?.currentUser || null;

  router.post("/", async (req, res) => {
    try {
      const user = currentUser(req);
      if (!user) return res.status(401).json({ error: "Please sign in first" });
      const listingId = String(req.body?.listingId || "");
      const message = String(req.body?.message || "").trim();
      if (!ObjectId.isValid(listingId)) return res.status(400).json({ error: "Valid listingId is required" });
      if (message.length > 2000) return res.status(400).json({ error: "Message must be 2000 characters or fewer" });

      const listings = req.app.locals.mineralListingCollection;
      const orders = req.app.locals.orderCollection;
      if (!listings || !orders) return res.status(503).json({ error: "Database unavailable" });

      const listing = await listings.findOne({ _id: new ObjectId(listingId), status: "approved" });
      if (!listing) return res.status(404).json({ error: "Approved listing not found" });
      if (String(listing.currency || "").toUpperCase() !== "PI" || !Number.isFinite(Number(listing.price)) || Number(listing.price) < 0.0000001) {
        return res.status(409).json({ error: "This listing does not have a valid GFAMOUS Pi price and cannot be ordered." });
      }
      const users = req.app.locals.userCollection;
      const messages = req.app.locals.orderMessageCollection;
      if (!users || !messages) return res.status(503).json({ error: "Chat service unavailable" });

      // New listings retain the verified Pi UID. Use it even if the seller's
      // user document is temporarily missing; the seller can sign in again and
      // the request will still appear under that same stable UID.
      let seller: any = null;
      try {
        if (listing.sellerUid) {
          seller = await users.findOne({ uid: String(listing.sellerUid) });
        }
        if (!seller?.uid && listing.sellerId) {
          const rawSellerId = String(listing.sellerId);
          const sellerObjectId = listing.sellerId instanceof ObjectId
            ? listing.sellerId
            : ObjectId.isValid(rawSellerId) ? new ObjectId(rawSellerId) : null;
          if (sellerObjectId) seller = await users.findOne({ _id: sellerObjectId });
        }
      } catch (lookupError) {
        console.warn("Seller profile lookup failed; checking listing identity:", lookupError);
      }
      const sellerUid = String(seller?.uid || listing.sellerUid || "");
      if (!sellerUid) {
        return res.status(409).json({
          error: "Seller identity is missing from this listing. The seller must sign in and update the listing before in-app chat can start.",
          code: "SELLER_IDENTITY_MISSING",
        });
      }
      if (sellerUid === user.uid) {
        return res.status(400).json({ error: "You cannot request your own listing" });
      }
      const sellerId = seller?._id || listing.sellerId || null;

      const existing = await orders.findOne({
        listingId: new ObjectId(listingId),
        buyerUid: user.uid,
        status: { $in: ["requested", "accepted"] },
      });
      if (existing) return res.status(409).json({ error: "You already have an active request for this listing", orderId: existing._id });

      const now = new Date();
      const order = {
        listingId: new ObjectId(listingId),
        listingSnapshot: {
          mineralType: listing.mineralType,
          description: listing.description,
          location: listing.location,
          weight: listing.weight,
          weightUnit: listing.weightUnit,
          price: listing.price,
          currency: listing.currency,
          askingPrice: listing.askingPrice,
          askingCurrency: listing.askingCurrency,
          gcvUsdPerPi: listing.gcvUsdPerPi || Number(process.env.PI_GCV_USD || 314159),
        },
        buyerId: user._id,
        buyerUid: user.uid,
        buyerUsername: user.username,
        sellerId,
        sellerUid,
        sellerUsername: seller?.username || listing.sellerUsername || listing.sellerName || "Seller",
        status: "requested" as OrderStatus,
        paymentStatus: "not_started",
        paymentProvider: "pi",
        createdAt: now,
        updatedAt: now,
        lastMessageAt: now,
      };
      const result = await orders.insertOne(order);
      const initialMessage = message || "I am interested in this mineral listing. Please contact me through this in-app conversation.";
      await messages.insertMany([
        {
          orderId: result.insertedId,
          senderUid: user.uid,
          senderUsername: user.username,
          body: initialMessage,
          messageType: "user",
          createdAt: now,
        },
        {
          orderId: result.insertedId,
          senderUid: "system",
          senderUsername: "GFAMOUS Assistant",
          body: "Karibu GFAMOUS! Ombi lako limehifadhiwa. Muuzaji akipatikana ataweza kukujibu hapa ndani ya GFAMOUS. Welcome! Your request is saved. The seller can reply here when available.",
          messageType: "system",
          createdAt: new Date(now.getTime() + 1),
        },
      ]);
      return res.status(201).json({ message: "In-app order request created", orderId: result.insertedId, status: "requested" });
    } catch (error) {
      console.error("Create marketplace order failed:", error);
      return res.status(500).json({ error: "Failed to create order request" });
    }
  });

  router.get("/mine", async (req, res) => {
    try {
      const user = currentUser(req);
      if (!user) return res.status(401).json({ error: "Please sign in first" });
      const orders = req.app.locals.orderCollection;
      if (!orders) return res.status(503).json({ error: "Database unavailable" });
      const items = await orders.find({ $or: [{ buyerUid: user.uid }, { sellerUid: user.uid }] }).sort({ updatedAt: -1 }).limit(100).toArray();
      return res.status(200).json({ orders: items });
    } catch (error) {
      console.error("Load marketplace orders failed:", error);
      return res.status(500).json({ error: "Failed to load orders" });
    }
  });

  router.get("/admin", async (req, res) => {
    try {
      const user = currentUser(req);
      if (!isModerator(user)) return res.status(403).json({ error: "Moderator access required" });
      const orders = req.app.locals.orderCollection;
      if (!orders) return res.status(503).json({ error: "Database unavailable" });
      const items = await orders.find({}).sort({ updatedAt: -1 }).limit(200).toArray();
      return res.status(200).json({ orders: items });
    } catch (error) {
      console.error("Load admin marketplace orders failed:", error);
      return res.status(500).json({ error: "Failed to load orders" });
    }
  });

  router.get("/:id/messages", async (req, res) => {
    try {
      const user = currentUser(req);
      if (!user) return res.status(401).json({ error: "Please sign in first" });
      if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Invalid order ID" });
      const orders = req.app.locals.orderCollection;
      const messages = req.app.locals.orderMessageCollection;
      if (!orders || !messages) return res.status(503).json({ error: "Database unavailable" });
      const order = await orders.findOne({ _id: new ObjectId(req.params.id) });
      if (!order) return res.status(404).json({ error: "Order not found" });
      const member = order.buyerUid === user.uid || order.sellerUid === user.uid;
      if (!member && !isModerator(user)) return res.status(403).json({ error: "Conversation access denied" });
      const items = await messages.find({ orderId: order._id }).sort({ createdAt: 1 }).limit(500).toArray();
      return res.status(200).json({ messages: items });
    } catch (error) {
      console.error("Load order messages failed:", error);
      return res.status(500).json({ error: "Failed to load messages" });
    }
  });

  router.post("/:id/messages", async (req, res) => {
    try {
      const user = currentUser(req);
      if (!user) return res.status(401).json({ error: "Please sign in first" });
      if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Invalid order ID" });
      const body = String(req.body?.body || "").trim();
      if (!body || body.length > 2000) return res.status(400).json({ error: "Message must contain 1 to 2000 characters" });
      const orders = req.app.locals.orderCollection;
      const messages = req.app.locals.orderMessageCollection;
      if (!orders || !messages) return res.status(503).json({ error: "Database unavailable" });
      const order = await orders.findOne({ _id: new ObjectId(req.params.id) });
      if (!order) return res.status(404).json({ error: "Order not found" });
      if (order.buyerUid !== user.uid && order.sellerUid !== user.uid) return res.status(403).json({ error: "Conversation access denied" });
      if (["rejected", "cancelled", "completed"].includes(order.status)) return res.status(409).json({ error: "This conversation is closed" });
      const now = new Date();
      const result = await messages.insertOne({ orderId: order._id, senderUid: user.uid, senderUsername: user.username, body, createdAt: now });
      await orders.updateOne({ _id: order._id }, { $set: { updatedAt: now, lastMessageAt: now } });
      return res.status(201).json({ message: "Message sent", messageId: result.insertedId });
    } catch (error) {
      console.error("Send order message failed:", error);
      return res.status(500).json({ error: "Failed to send message" });
    }
  });

  router.patch("/:id/status", async (req, res) => {
    try {
      const user = currentUser(req);
      if (!user) return res.status(401).json({ error: "Please sign in first" });
      if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Invalid order ID" });
      const status = String(req.body?.status || "") as OrderStatus;
      if (!["accepted", "rejected", "cancelled", "completed"].includes(status)) return res.status(400).json({ error: "Unsupported order status" });
      const orders = req.app.locals.orderCollection;
      if (!orders) return res.status(503).json({ error: "Database unavailable" });
      const order = await orders.findOne({ _id: new ObjectId(req.params.id) });
      if (!order) return res.status(404).json({ error: "Order not found" });
      const moderator = isModerator(user);
      const isBuyer = order.buyerUid === user.uid;
      const isSeller = order.sellerUid === user.uid;
      if (status === "completed") {
        if (order.paymentStatus !== "paid" || order.paymentProvider !== "pi" || String(order.listingSnapshot?.currency).toUpperCase() !== "PI") {
          return res.status(409).json({ error: "A completed Pi Network payment is required before this order can be completed" });
        }
        if ((!isBuyer && !isSeller) || order.status !== "accepted") {
          return res.status(403).json({ error: "Only the buyer and seller can confirm handover" });
        }
        const now = new Date();
        const confirmation = isBuyer ? { buyerConfirmedAt: now } : { sellerConfirmedAt: now };
        await orders.updateOne({ _id: order._id, status: "accepted" }, { $set: { ...confirmation, updatedAt: now } });
        const refreshed = await orders.findOne({ _id: order._id });
        const bothConfirmed = Boolean(refreshed?.buyerConfirmedAt && refreshed?.sellerConfirmedAt);
        if (bothConfirmed) {
          await orders.updateOne({ _id: order._id, status: "accepted" }, { $set: { status: "completed", completedAt: now, updatedAt: now } });
        }
        const finalOrder = await orders.findOne({ _id: order._id });
        return res.status(200).json({
          message: finalOrder?.status === "completed"
            ? "Buyer and seller both confirmed handover"
            : "Your confirmation was saved; the other party must also confirm handover",
          status: finalOrder?.status || "accepted",
          buyerConfirmed: Boolean(finalOrder?.buyerConfirmedAt),
          sellerConfirmed: Boolean(finalOrder?.sellerConfirmedAt),
        });
      }
      const allowed = moderator || (status === "cancelled" && isBuyer && order.status === "requested") || (status === "accepted" && isSeller && order.status === "requested") || (status === "rejected" && isSeller && order.status === "requested");
      if (!allowed) return res.status(403).json({ error: "You are not allowed to change this order status" });
      const update = await orders.updateOne({ _id: order._id, status: order.status }, { $set: { status, updatedAt: new Date() } });
      if (!update.matchedCount) return res.status(409).json({ error: "Order status changed; refresh and try again" });
      return res.status(200).json({ message: "Order status updated", status });
    } catch (error) {
      console.error("Update marketplace order failed:", error);
      return res.status(500).json({ error: "Failed to update order" });
    }
  });
}
