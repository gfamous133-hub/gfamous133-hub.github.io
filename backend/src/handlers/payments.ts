import { Router } from "express";
import platformAPIClient from "../services/platformAPIClient";
import { randomBytes } from "crypto";
import { writeSecurityEvent } from "../services/auditLog";
import "../types/session";

export default function mountPaymentsEndpoints(router: Router) {
  // Pi invokes onIncompletePaymentFound during authentication, before the
  // browser has necessarily established an application session. Authenticate
  // recovery against Pi's server-side payment record and the order linkage.
  router.post("/incomplete", async (req, res) => {
    try {
      const payment = req.body?.payment;
      const paymentId = String(payment?.identifier || "");
      const callbackTxid = String(payment?.transaction?.txid || "");
      if (!/^[A-Za-z0-9_-]{8,160}$/.test(paymentId) || !callbackTxid) {
        return res.status(400).json({ error: "invalid_payment" });
      }

      const verified = await platformAPIClient.get(`/v2/payments/${encodeURIComponent(paymentId)}`);
      const serverPayment = verified.data;
      const buyerUid = String(serverPayment?.user_uid || "");
      const txid = String(serverPayment?.transaction?.txid || "");
      if (!buyerUid || !txid || txid !== callbackTxid ||
          serverPayment?.status?.developer_approved !== true ||
          serverPayment?.status?.transaction_verified !== true ||
          serverPayment?.transaction?.verified !== true) {
        return res.status(409).json({ error: "payment_mismatch_or_unverified" });
      }

      const orders = req.app.locals.orderCollection;
      const order = await orders.findOne({
        piPaymentId: paymentId,
        buyerUid,
        status: "accepted",
        paymentProvider: "pi",
      });
      if (!order || String(order.listingSnapshot?.currency).toUpperCase() !== "PI" ||
          Number(serverPayment?.amount) !== Number(order.listingSnapshot?.price)) {
        return res.status(404).json({ error: "marketplace_order_not_found_or_mismatched" });
      }

      const receipts = req.app.locals.paymentReceiptCollection;
      if (!receipts) return res.status(503).json({ error: "receipt_storage_unavailable" });

      if (order.paymentStatus === "paid") {
        if (order.transactionId !== txid) return res.status(409).json({ error: "order_already_paid_with_different_transaction" });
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
            status: "PAID_VERIFIED", issuedAt: new Date(),
          };
          await receipts.updateOne({ orderId: String(order._id) }, { $setOnInsert: record }, { upsert: true });
          receipt = await receipts.findOne({ orderId: String(order._id) });
        }
        return res.status(200).json({ message: "Payment already completed", receipt });
      }

      // If Pi already completed this payment, do not submit completion twice.
      if (serverPayment?.status?.developer_completed !== true) {
        await platformAPIClient.post(`/v2/payments/${encodeURIComponent(paymentId)}/complete`, { txid });
      }
      const completionCheck = await platformAPIClient.get(`/v2/payments/${encodeURIComponent(paymentId)}`);
      const completedPayment = completionCheck.data;
      if (completedPayment?.status?.developer_completed !== true ||
          completedPayment?.status?.transaction_verified !== true ||
          completedPayment?.transaction?.verified !== true ||
          completedPayment?.transaction?.txid !== txid) {
        return res.status(409).json({ error: "Pi completion has not been confirmed by the platform" });
      }

      const now = new Date();
      const update = await orders.updateOne(
        { _id: order._id, piPaymentId: paymentId, buyerUid, paymentStatus: { $ne: "paid" } },
        { $set: { paymentStatus: "paid", transactionId: txid, paidAt: now, updatedAt: now } }
      );
      const savedOrder = await orders.findOne({ _id: order._id });
      if (!savedOrder || savedOrder.paymentStatus !== "paid" || savedOrder.transactionId !== txid) {
        return res.status(409).json({ error: "order_payment_state_conflict" });
      }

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
          status: "PAID_VERIFIED", issuedAt: new Date(),
        };
        await receipts.updateOne({ orderId: String(order._id) }, { $setOnInsert: receipt }, { upsert: true });
        await writeSecurityEvent(req, "payment_receipt_issued", buyerUid, {
          orderId: String(order._id), receiptNumber: receipt.receiptNumber, transactionId: txid,
        });
      }

      return res.status(200).json({
        message: update.modifiedCount ? "Incomplete marketplace payment completed" : "Marketplace payment recovered",
        receipt: await receipts.findOne({ orderId: String(order._id) }),
      });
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
      message: "Use the verified GFAMOUS marketplace Pi payment flow.",
    }));
  }
}
