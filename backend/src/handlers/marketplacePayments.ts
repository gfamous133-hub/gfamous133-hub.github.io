import { Router } from "express";
import { ObjectId } from "mongodb";
import platformAPIClient from "../services/platformAPIClient";

export default function mountMarketplacePaymentEndpoints(router: Router) {
  const user = (req: any) => req.session?.currentUser || null;

  router.get("/details/:orderId", async (req, res) => {
    const current = user(req);
    if (!current) return res.status(401).json({ error: "Please sign in first" });
    if (!ObjectId.isValid(req.params.orderId)) return res.status(400).json({ error: "Invalid order ID" });
    const orders = req.app.locals.orderCollection;
    const listings = req.app.locals.mineralListingCollection;
    const order = await orders?.findOne({ _id: new ObjectId(req.params.orderId) });
    if (!order) return res.status(404).json({ error: "Order not found" });
    if (order.buyerUid !== current.uid && order.sellerUid !== current.uid) return res.status(403).json({ error: "Order access denied" });
    const listing = await listings?.findOne({ _id: order.listingId });
    return res.json({
      sellerPhone: listing?.phone || listing?.contact || "",
      currency: order.listingSnapshot?.currency || "",
      price: order.listingSnapshot?.price || 0,
      paymentStatus: order.paymentStatus || "not_started",
      paymentProvider: order.paymentProvider || "",
      paymentReference: order.paymentReference || "",
      paymentOperator: order.paymentOperator || "",
      piPaymentId: order.piPaymentId || "",
      transactionId: order.transactionId || "",
    });
  });

  router.post("/pi/approve", async (req, res) => {
    try {
      const current = user(req);
      if (!current) return res.status(401).json({ error: "Please sign in first" });
      const paymentId = String(req.body?.paymentId || "");
      if (!paymentId) return res.status(400).json({ error: "paymentId is required" });
      const response = await platformAPIClient.get(`/v2/payments/${encodeURIComponent(paymentId)}`);
      const payment = response.data;
      const orderId = String(payment?.metadata?.orderId || "");
      if (!ObjectId.isValid(orderId)) return res.status(400).json({ error: "Payment is not linked to a valid mineral order" });
      const orders = req.app.locals.orderCollection;
      const order = await orders.findOne({ _id: new ObjectId(orderId) });
      if (!order || order.buyerUid !== current.uid || payment?.user_uid !== current.uid) return res.status(403).json({ error: "Payment owner or order mismatch" });
      if (order.status !== "accepted" || String(order.listingSnapshot?.currency).toUpperCase() !== "PI") return res.status(409).json({ error: "This order is not eligible for Pi payment" });
      if (Number(payment.amount) !== Number(order.listingSnapshot?.price)) return res.status(400).json({ error: "Payment amount does not match the accepted order price" });
      if (order.piPaymentId && order.piPaymentId !== paymentId) return res.status(409).json({ error: "Another Pi payment is already linked to this order" });
      await platformAPIClient.post(`/v2/payments/${encodeURIComponent(paymentId)}/approve`);
      await orders.updateOne({ _id: order._id }, { $set: { piPaymentId: paymentId, paymentProvider: "pi", paymentStatus: "processing", updatedAt: new Date() } });
      return res.json({ approved: true });
    } catch (error: any) {
      console.error("Marketplace Pi approval failed:", error?.response?.data || error);
      return res.status(502).json({ error: "Pi payment approval failed. No payment has been confirmed." });
    }
  });

  router.post("/pi/complete", async (req, res) => {
    try {
      const current = user(req);
      if (!current) return res.status(401).json({ error: "Please sign in first" });
      const paymentId = String(req.body?.paymentId || "");
      const txid = String(req.body?.txid || "");
      if (!paymentId || !txid) return res.status(400).json({ error: "paymentId and txid are required" });
      const orders = req.app.locals.orderCollection;
      const order = await orders.findOne({ piPaymentId: paymentId, buyerUid: current.uid });
      if (!order || order.status !== "accepted" || order.paymentProvider !== "pi") return res.status(404).json({ error: "Matching accepted Pi order not found" });
      const response = await platformAPIClient.get(`/v2/payments/${encodeURIComponent(paymentId)}`);
      const payment = response.data;
      if (payment?.user_uid !== current.uid || Number(payment?.amount) !== Number(order.listingSnapshot?.price)) return res.status(400).json({ error: "Pi payment details do not match this order" });
      if (payment?.transaction?.txid && payment.transaction.txid !== txid) return res.status(400).json({ error: "Transaction ID mismatch" });
      await platformAPIClient.post(`/v2/payments/${encodeURIComponent(paymentId)}/complete`, { txid });
      await orders.updateOne({ _id: order._id, piPaymentId: paymentId }, { $set: { paymentStatus: "paid", transactionId: txid, paidAt: new Date(), updatedAt: new Date() } });
      return res.json({ paid: true, transactionId: txid });
    } catch (error: any) {
      console.error("Marketplace Pi completion failed:", error?.response?.data || error);
      return res.status(502).json({ error: "Pi has not confirmed completion. The order remains unpaid." });
    }
  });

  router.post("/tzs/reference", async (req, res) => {
    try {
      const current = user(req);
      if (!current) return res.status(401).json({ error: "Please sign in first" });
      const orderId = String(req.body?.orderId || "");
      const reference = String(req.body?.reference || "").trim();
      const operator = String(req.body?.operator || "").trim();
      if (!ObjectId.isValid(orderId) || reference.length < 5 || reference.length > 80) return res.status(400).json({ error: "Enter a valid mobile-money transaction reference" });
      if (!["M-Pesa", "Airtel Money", "Tigo Pesa"].includes(operator)) return res.status(400).json({ error: "Choose a supported mobile-money network" });
      const orders = req.app.locals.orderCollection;
      const order = await orders.findOne({ _id: new ObjectId(orderId), buyerUid: current.uid });
      if (!order || order.status !== "accepted" || String(order.listingSnapshot?.currency).toUpperCase() !== "TZS") return res.status(409).json({ error: "This order is not eligible for TZS payment" });
      if (order.paymentStatus === "paid") return res.status(409).json({ error: "This order is already marked paid" });
      await orders.updateOne({ _id: order._id }, { $set: { paymentProvider: "mobile_money", paymentStatus: "pending_seller_confirmation", paymentOperator: operator, paymentReference: reference, paymentSubmittedAt: new Date(), updatedAt: new Date() } });
      return res.json({ submitted: true, paymentStatus: "pending_seller_confirmation" });
    } catch (error) {
      console.error("TZS payment reference submission failed:", error);
      return res.status(500).json({ error: "Could not submit payment reference" });
    }
  });

  router.post("/tzs/confirm", async (req, res) => {
    try {
      const current = user(req);
      if (!current) return res.status(401).json({ error: "Please sign in first" });
      const orderId = String(req.body?.orderId || "");
      if (!ObjectId.isValid(orderId)) return res.status(400).json({ error: "Invalid order ID" });
      const orders = req.app.locals.orderCollection;
      const order = await orders.findOne({ _id: new ObjectId(orderId), sellerUid: current.uid });
      if (!order || order.status !== "accepted" || order.paymentProvider !== "mobile_money" || order.paymentStatus !== "pending_seller_confirmation") return res.status(409).json({ error: "No pending mobile-money payment to confirm" });
      await orders.updateOne({ _id: order._id, paymentStatus: "pending_seller_confirmation" }, { $set: { paymentStatus: "paid", paidAt: new Date(), paymentConfirmedBy: current.uid, updatedAt: new Date() } });
      return res.json({ paid: true });
    } catch (error) {
      console.error("TZS payment confirmation failed:", error);
      return res.status(500).json({ error: "Could not confirm payment" });
    }
  });
}
