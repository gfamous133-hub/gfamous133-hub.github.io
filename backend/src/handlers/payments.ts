import { Router } from "express";
import platformAPIClient from "../services/platformAPIClient";
import { randomBytes } from "crypto";
import { writeSecurityEvent } from "../services/auditLog";
import "../types/session";

export default function mountPaymentsEndpoints(router: Router) {
  // Resume only an existing, accepted marketplace order. Never trust client-side paid flags.
  router.post("/incomplete", async (req, res) => {
    try {
      const currentUser = req.session.currentUser;
      if (!currentUser?.uid) return res.status(401).json({ error: "unauthorized" });
      const payment = req.body?.payment;
      const paymentId = String(payment?.identifier || "");
      const txid = String(payment?.transaction?.txid || "");
      if (!/^[A-Za-z0-9_-]{8,160}$/.test(paymentId) || !txid) return res.status(400).json({ error: "invalid_payment" });

      const orders = req.app.locals.orderCollection;
      const order = await orders.findOne({ piPaymentId: paymentId, buyerUid: currentUser.uid, status: "accepted", paymentProvider: "pi" });
      if (!order || String(order.listingSnapshot?.currency).toUpperCase() !== "PI") return res.status(404).json({ error: "marketplace_order_not_found" });

      const verified = await platformAPIClient.get(`/v2/payments/${encodeURIComponent(paymentId)}`);
      const serverPayment = verified.data;
      if (serverPayment?.user_uid !== currentUser.uid ||
          Number(serverPayment?.amount) !== Number(order.listingSnapshot?.price) ||
          serverPayment?.transaction?.txid !== txid ||
          serverPayment?.status?.developer_approved !== true ||
          serverPayment?.status?.transaction_verified !== true) {
        return res.status(400).json({ error: "payment_mismatch_or_unverified" });
      }
      if (order.paymentStatus === "paid" && order.transactionId === txid) {
        const receipts = req.app.locals.paymentReceiptCollection;
        let receipt = await receipts.findOne({ orderId: String(order._id) });
        if (!receipt) {
          const record = {
            receiptNumber: `GFM-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(4).toString("hex").toUpperCase()}`,
            orderId: String(order._id), paymentId, transactionId: txid,
            buyerUid: order.buyerUid, sellerUid: order.sellerUid,
            buyerUsername: order.buyerUsername || "", sellerUsername: order.sellerUsername || "",
            mineralType: order.listingSnapshot?.mineralType || "Mineral",
            location: order.listingSnapshot?.location || "",
            weight: order.listingSnapshot?.weight ?? null,
            weightUnit: order.listingSnapshot?.weightUnit || "",
            amountPi: Number(order.listingSnapshot?.price), currency: "PI",
            status: "PAID_VERIFIED", issuedAt: new Date()
          };
          await receipts.updateOne({ orderId: String(order._id) }, { $setOnInsert: record }, { upsert: true });
          receipt = await receipts.findOne({ orderId: String(order._id) });
        }
        return res.status(200).json({ message: "Payment already completed", receipt });
      }

      if (serverPayment?.transaction?.verified !== true) return res.status(400).json({ error: "payment_not_verified" });
      await platformAPIClient.post(`/v2/payments/${encodeURIComponent(paymentId)}/complete`, { txid });
      await orders.updateOne({ _id: order._id, piPaymentId: paymentId }, { $set: { paymentStatus: "paid", transactionId: txid, paidAt: new Date(), updatedAt: new Date() } });
      const receipts = req.app.locals.paymentReceiptCollection;
      const existing = await receipts.findOne({ orderId: String(order._id) });
      if (!existing) {
        const receipt = {
          receiptNumber: `GFM-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(4).toString("hex").toUpperCase()}`,
          orderId: String(order._id), paymentId, transactionId: txid,
          buyerUid: order.buyerUid, sellerUid: order.sellerUid,
          buyerUsername: order.buyerUsername || "", sellerUsername: order.sellerUsername || "",
          mineralType: order.listingSnapshot?.mineralType || "Mineral",
          location: order.listingSnapshot?.location || "",
          weight: order.listingSnapshot?.weight ?? null,
          weightUnit: order.listingSnapshot?.weightUnit || "",
          amountPi: Number(order.listingSnapshot?.price), currency: "PI",
          status: "PAID_VERIFIED", issuedAt: new Date()
        };
        await receipts.updateOne({ orderId: String(order._id) }, { $setOnInsert: receipt }, { upsert: true });
        await writeSecurityEvent(req, "payment_receipt_issued", order.buyerUid, { orderId: String(order._id), receiptNumber: receipt.receiptNumber, transactionId: txid });
      }
      return res.status(200).json({ message: "Incomplete marketplace payment completed", receipt: await receipts.findOne({ orderId: String(order._id) }) });
    } catch (err: any) {
      console.error("Error handling incomplete marketplace payment:", err?.response?.data || err?.message || err);
      return res.status(502).json({ error: "payment_completion_failed", message: "Pi has not confirmed payment completion" });
    }
  });

  // The old generic endpoints were unsafe: they could create arbitrary payment records
  // or mark orders paid without a server-verified Pi transaction.
  for (const route of ["/approve", "/complete", "/cancelled_payment"]) {
    router.all(route, (_req, res) => res.status(410).json({
      error: "legacy_payment_route_disabled",
      message: "Use the verified GFAMOUS marketplace Pi payment flow."
    }));
  }
}
