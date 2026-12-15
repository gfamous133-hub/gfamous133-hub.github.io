import axios from "axios";
import { Router } from "express";
import platformAPIClient from "../services/platformAPIClient";
import "../types/session";

export default function mountPaymentsEndpoints(router: Router) {
  // handle the incomplete payment
  router.post("/incomplete", async (req, res) => {
    try {
      const currentUser = req.session.currentUser;
      if (!currentUser?.uid) return res.status(401).json({ error: "unauthorized" });
      const payment = req.body?.payment;
      const paymentId = String(payment?.identifier || "");
      const txid = String(payment?.transaction?.txid || "");
      if (!paymentId || !txid) return res.status(400).json({ error: "invalid_payment" });
      const orders = req.app.locals.orderCollection;
      const order = await orders.findOne({ piPaymentId: paymentId, buyerUid: currentUser.uid });
      if (!order || order.status !== "accepted" || Number(payment.amount) !== Number(order.listingSnapshot?.price)) {
        return res.status(404).json({ error: "marketplace_order_not_found" });
      }
      const verified = await platformAPIClient.get(`/v2/payments/${encodeURIComponent(paymentId)}`);
      if (verified.data?.user_uid !== currentUser.uid || Number(verified.data?.amount) !== Number(order.listingSnapshot?.price) ||
          verified.data?.transaction?.txid !== txid) {
        return res.status(400).json({ error: "payment_mismatch" });
      }
      await platformAPIClient.post(`/v2/payments/${encodeURIComponent(paymentId)}/complete`, { txid });
      await orders.updateOne({ _id: order._id, piPaymentId: paymentId }, { $set: { paymentStatus: "paid", transactionId: txid, paidAt: new Date(), updatedAt: new Date() } });
      return res.status(200).json({ message: "Incomplete marketplace payment completed" });
    } catch (err: any) {
      console.error("Error handling incomplete marketplace payment:", err?.response?.data || err);
      return res.status(502).json({ error: "payment_completion_failed", message: "Pi has not confirmed payment completion" });
    }
  });

  // approve the current payment
  router.post("/approve", async (req, res) => {
    try {
      if (!req.session.currentUser) {
        return res.status(401).json({ error: "unauthorized", message: "User needs to sign in first" });
      }

      const app = req.app;
      const paymentId = req.body.paymentId;
      const currentPayment = await platformAPIClient.get(`/v2/payments/${paymentId}`);
      const orderCollection = app.locals.orderCollection;

      /* 
        Implement your logic here 
        e.g. creating an order record, reserve an item if the quantity is limited, etc...
      */

      await orderCollection.insertOne({
        pi_payment_id: paymentId,
        product_id: currentPayment.data.metadata.productId,
        user: req.session.currentUser.uid,
        txid: null,
        paid: false,
        cancelled: false,
        created_at: new Date(),
      });

      await platformAPIClient.post(`/v2/payments/${paymentId}/approve`);
      return res.status(200).json({ message: `Approved the payment ${paymentId}` });
    } catch (err) {
      console.error("Error approving payment:", err);
      return res.status(500).json({ error: "internal_error", message: "Failed to approve payment" });
    }
  });

  // complete the current payment
  router.post("/complete", async (req, res) => {
    try {
      const app = req.app;
      const paymentId = req.body.paymentId;
      const txid = req.body.txid;
      const orderCollection = app.locals.orderCollection;

      /* 
        Implement your logic here
        e.g. verify the transaction, deliver the item to the user, etc...
      */

      await orderCollection.updateOne({ pi_payment_id: paymentId }, { $set: { txid: txid, paid: true } });
      await platformAPIClient.post(`/v2/payments/${paymentId}/complete`, { txid });
      return res.status(200).json({ message: `Completed the payment ${paymentId}` });
    } catch (err) {
      console.error("Error completing payment:", err);
      return res.status(500).json({ error: "internal_error", message: "Failed to complete payment" });
    }
  });

  // handle the cancelled payment
  router.post("/cancelled_payment", async (req, res) => {
    try {
      const app = req.app;
      const paymentId = req.body.paymentId;
      const orderCollection = app.locals.orderCollection;

      /*
        Implement your logic here
        e.g. mark the order record to cancelled, etc...
      */

      await orderCollection.updateOne({ pi_payment_id: paymentId }, { $set: { cancelled: true } });
      return res.status(200).json({ message: `Cancelled the payment ${paymentId}` });
    } catch (err) {
      console.error("Error cancelling payment:", err);
      return res.status(500).json({ error: "internal_error", message: "Failed to cancel payment" });
    }
  });
}
