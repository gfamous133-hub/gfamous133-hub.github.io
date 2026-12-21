import { Router } from "express";
import axios from "axios";
import { ObjectId } from "mongodb";
import { randomBytes } from "crypto";
import platformAPIClient from "../services/platformAPIClient";
import { writeSecurityEvent } from "../services/auditLog";

let cachedRates: { rates: Record<string, number>; gcvUsdPerPi: number; updatedAt: string } | null = null;
let cachedAt = 0;

// Marketplace settlement is deliberately disabled until a verified seller payout
// workflow and its operational controls are implemented. Do not enable by env flag alone.
const MARKETPLACE_SETTLEMENT_READY = false;

export default function mountMarketplacePaymentEndpoints(router: Router) {
  const user = (req: any) => req.session?.currentUser || null;

  // Indicative market conversion only. Pi remains the sole payment currency.
  router.get("/rates", async (_req, res) => {
    try {
      if (cachedRates && Date.now() - cachedAt < 5 * 60 * 1000) return res.json(cachedRates);
      const fxResponse = await axios.get("https://open.er-api.com/v6/latest/USD", { timeout: 10000 });
      const rates = fxResponse.data?.rates;
      const gcvUsdPerPi = Number(process.env.PI_GCV_USD || 314159);
      if (!rates || typeof rates !== "object" || !Number.isFinite(gcvUsdPerPi) || gcvUsdPerPi <= 0) {
        throw new Error("GCV or currency conversion data is invalid");
      }
      cachedRates = { rates, gcvUsdPerPi, updatedAt: new Date().toISOString() };
      cachedAt = Date.now();
      return res.json(cachedRates);
    } catch (error: any) {
      console.error("Indicative Pi conversion rates unavailable:", error?.response?.data || error?.message || error);
      if (cachedRates) return res.json({ ...cachedRates, stale: true });
      return res.status(503).json({ error: "Indicative conversion rates are temporarily unavailable" });
    }
  });

  // Global spot price is quoted in USD per troy ounce. Cache each response for 30 seconds to respect the provider refresh cadence.
  let cachedGoldSpot: { priceUsdPerOunce: number; priceUsdPerGram: number; updatedAt: string; source: string; cachedAt: number } | null = null;
  router.get("/gold-market-price", async (_req, res) => {
    try {
      if (cachedGoldSpot && Date.now() - cachedGoldSpot.cachedAt < 30_000) {
        const { cachedAt: _cachedAt, ...payload } = cachedGoldSpot;
        return res.json(payload);
      }
      const response = await axios.get("https://api.gold-api.com/price/XAU", { timeout: 10000 });
      const rawPrice = Number(response.data?.price);
      const rawUpdatedAt = response.data?.updatedAt || response.data?.updated_at || response.data?.timestamp;
      const updatedAt = rawUpdatedAt ? new Date(rawUpdatedAt).toISOString() : "";
      if (!Number.isFinite(rawPrice) || rawPrice <= 0 || !updatedAt || !Number.isFinite(new Date(updatedAt).getTime())) throw new Error("Invalid gold spot response");
      const record = { priceUsdPerOunce: rawPrice, priceUsdPerGram: rawPrice / 31.1034768, updatedAt, source: "Gold-API.com", cachedAt: Date.now() };
      cachedGoldSpot = record;
      const { cachedAt: _cachedAt, ...payload } = record;
      return res.json(payload);
    } catch (error: any) {
      console.error("Live gold spot price unavailable:", error?.response?.data || error?.message || error);
      if (cachedGoldSpot && Date.now() - cachedGoldSpot.cachedAt < 10 * 60 * 1000) {
        const { cachedAt: _cachedAt, ...payload } = cachedGoldSpot;
        return res.json({ ...payload, stale: true });
      }
      return res.status(503).json({ error: "Live gold market reference is temporarily unavailable" });
    }
  });

  // Receipts are created only after the Pi API confirms transaction verification and completion.
  const issueReceipt = async (req: any, order: any, paymentId: string, txid: string) => {
    const receipts = req.app.locals.paymentReceiptCollection;
    if (!receipts) throw new Error("Payment receipt storage is unavailable");
    const existing = await receipts.findOne({ orderId: String(order._id) });
    if (existing) {
      if (existing.transactionId !== txid) throw new Error("Order already has a receipt for a different transaction");
      return existing;
    }
    const receipt = {
      receiptNumber: `GFM-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(4).toString("hex").toUpperCase()}`,
      orderId: String(order._id),
      paymentId,
      transactionId: txid,
      buyerUid: order.buyerUid,
      sellerUid: order.sellerUid,
      buyerUsername: order.buyerUsername || "",
      sellerUsername: order.sellerUsername || "",
      mineralType: order.listingSnapshot?.mineralType || "Mineral",
      location: order.listingSnapshot?.location || "",
      weight: order.listingSnapshot?.weight ?? null,
      weightUnit: order.listingSnapshot?.weightUnit || "",
      amountPi: Number(order.listingSnapshot?.price),
      currency: "PI",
      status: "PAID_VERIFIED",
      issuedAt: new Date(),
    };
    await receipts.updateOne(
      { orderId: String(order._id) },
      { $setOnInsert: receipt },
      { upsert: true }
    );
    const saved = await receipts.findOne({ orderId: String(order._id) });
    if (!saved || saved.transactionId !== txid) throw new Error("Could not safely issue the payment receipt");
    await writeSecurityEvent(req, "payment_receipt_issued", order.buyerUid, {
      orderId: String(order._id), receiptNumber: saved.receiptNumber, transactionId: txid
    });
    return saved;
  };

  router.get("/receipt/:orderId", async (req, res) => {
    const current = user(req);
    if (!current) return res.status(401).json({ error: "Please sign in first" });
    if (!ObjectId.isValid(req.params.orderId)) return res.status(400).json({ error: "Invalid order ID" });
    const orderId = req.params.orderId;
    const orders = req.app.locals.orderCollection;
    const order = await orders?.findOne({ _id: new ObjectId(orderId) });
    if (!order) return res.status(404).json({ error: "Order not found" });
    if (order.buyerUid !== current.uid && order.sellerUid !== current.uid) return res.status(403).json({ error: "Receipt access denied" });
    if (order.paymentStatus !== "paid" || !order.transactionId) return res.status(404).json({ error: "A verified payment receipt is not available yet" });
    const receipt = await req.app.locals.paymentReceiptCollection?.findOne({ orderId });
    if (!receipt) return res.status(404).json({ error: "Receipt is being prepared. Please try again shortly." });
    return res.json(receipt);
  });

  router.get("/details/:orderId", async (req, res) => {
    const current = user(req);
    if (!current) return res.status(401).json({ error: "Please sign in first" });
    if (!ObjectId.isValid(req.params.orderId)) return res.status(400).json({ error: "Invalid order ID" });
    const orders = req.app.locals.orderCollection;
    const order = await orders?.findOne({ _id: new ObjectId(req.params.orderId) });
    if (!order) return res.status(404).json({ error: "Order not found" });
    if (order.buyerUid !== current.uid && order.sellerUid !== current.uid) return res.status(403).json({ error: "Order access denied" });
    return res.json({
      currency: "PI",
      paymentsEnabled: MARKETPLACE_SETTLEMENT_READY,
      price: order.listingSnapshot?.price || 0,
      askingPrice: order.listingSnapshot?.askingPrice || 0,
      askingCurrency: order.listingSnapshot?.askingCurrency || "",
      gcvUsdPerPi: order.listingSnapshot?.gcvUsdPerPi || Number(process.env.PI_GCV_USD || 314159),
      paymentStatus: order.paymentStatus || "not_started",
      paymentProvider: order.paymentProvider || "pi",
      piPaymentId: order.piPaymentId || "",
      transactionId: order.transactionId || "",
    });
  });

  router.post("/pi/approve", async (req, res) => {
    try {
      if (!MARKETPLACE_SETTLEMENT_READY) {
        return res.status(503).json({ error: "Pi marketplace checkout is temporarily disabled until seller settlement is configured." });
      }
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
      if (order.status !== "accepted" || String(order.listingSnapshot?.currency).toUpperCase() !== "PI" || !Number.isFinite(Number(order.listingSnapshot?.price)) || Number(order.listingSnapshot?.price) < 0.0000001) return res.status(409).json({ error: "Only accepted, valid Pi-priced orders can be paid" });
      if (Number(payment.amount) !== Number(order.listingSnapshot?.price)) return res.status(400).json({ error: "Payment amount does not match the accepted Pi price" });
      if (order.piPaymentId && order.piPaymentId !== paymentId) return res.status(409).json({ error: "Another Pi payment is already linked to this order" });
      await platformAPIClient.post(`/v2/payments/${encodeURIComponent(paymentId)}/approve`);
      await orders.updateOne({ _id: order._id }, { $set: { piPaymentId: paymentId, paymentProvider: "pi", paymentStatus: "processing", updatedAt: new Date() } });
      await writeSecurityEvent(req, "pi_payment_approved", current.uid, { orderId: orderId, paymentId: paymentId });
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
      if (!order || order.status !== "accepted" || order.paymentProvider !== "pi" || String(order.listingSnapshot?.currency).toUpperCase() !== "PI") return res.status(404).json({ error: "Matching accepted Pi order not found" });
      const response = await platformAPIClient.get(`/v2/payments/${encodeURIComponent(paymentId)}`);
      const payment = response.data;
      if (payment?.user_uid !== current.uid || Number(payment?.amount) !== Number(order.listingSnapshot?.price)) return res.status(400).json({ error: "Pi payment details do not match this order" });
      if (payment?.status?.developer_approved !== true || payment?.status?.transaction_verified !== true || payment?.transaction?.verified !== true || payment?.transaction?.txid !== txid) return res.status(409).json({ error: "Pi has not verified this transaction" });
      if (order.paymentStatus === "paid" && order.transactionId === txid) { const receipt = await issueReceipt(req, order, paymentId, txid); return res.json({ paid: true, transactionId: txid, receipt, alreadyCompleted: true }); }
      await platformAPIClient.post(`/v2/payments/${encodeURIComponent(paymentId)}/complete`, { txid });
      const completionCheck = await platformAPIClient.get(`/v2/payments/${encodeURIComponent(paymentId)}`);
      const completedPayment = completionCheck.data;
      if (completedPayment?.status?.developer_completed !== true ||
          completedPayment?.status?.transaction_verified !== true ||
          completedPayment?.transaction?.verified !== true ||
          completedPayment?.transaction?.txid !== txid) {
        return res.status(409).json({ error: "Pi completion has not been confirmed by the platform" });
      }
      await orders.updateOne({ _id: order._id, piPaymentId: paymentId }, { $set: { paymentStatus: "paid", transactionId: txid, paidAt: new Date(), updatedAt: new Date() } });
      const receipt = await issueReceipt(req, order, paymentId, txid);
      await writeSecurityEvent(req, "pi_payment_completed", current.uid, { orderId: String(order._id), paymentId: paymentId, transactionId: txid });
      return res.json({ paid: true, transactionId: txid, receipt });
    } catch (error: any) {
      console.error("Marketplace Pi completion failed:", error?.response?.data || error);
      return res.status(502).json({ error: "Pi has not confirmed completion. The order remains unpaid." });
    }
  });
}
