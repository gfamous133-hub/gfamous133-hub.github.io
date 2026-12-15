import { useEffect, useState } from "react";
import { axiosClient } from "../lib/axiosClient";

type PaymentOrder = {
  _id: string;
  buyerUid: string;
  sellerUid: string;
  status: string;
  listingSnapshot?: { mineralType?: string; price?: number; currency?: string };
};

type Details = {
  sellerPhone: string;
  paymentStatus: string;
  paymentOperator?: string;
  paymentReference?: string;
  transactionId?: string;
};

const panel: React.CSSProperties = { marginTop: 14, padding: 14, border: "1px solid #d8aa35", borderRadius: 9, background: "#fff9e8" };
const field: React.CSSProperties = { width: "100%", padding: 10, margin: "7px 0 12px", boxSizing: "border-box", border: "1px solid #c9a33b", borderRadius: 6 };

export default function OrderPaymentPanel({ order, currentUid, onUpdated }: { order: PaymentOrder; currentUid: string; onUpdated: () => void }) {
  const [details, setDetails] = useState<Details | null>(null);
  const [operator, setOperator] = useState("M-Pesa");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const currency = String(order.listingSnapshot?.currency || "").toUpperCase();
  const isBuyer = order.buyerUid === currentUid;
  const isSeller = order.sellerUid === currentUid;

  const load = async () => {
    try {
      const response = await axiosClient.get(`/marketplace-payments/details/${order._id}`);
      setDetails(response.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not load payment details");
    }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(); }, 5000);
    return () => window.clearInterval(timer);
  }, [order._id]);

  const startPiPayment = async () => {
    if (!window.Pi?.createPayment) {
      setError("Pi SDK haipatikani. Fungua GFAMOUS ndani ya Pi Browser.");
      return;
    }
    setBusy(true); setError(""); setMessage("");
    try {
      await window.Pi.createPayment({
        amount: Number(order.listingSnapshot?.price),
        memo: `GFAMOUS mineral order ${order._id}`,
        metadata: { orderId: order._id, purpose: "mineral_marketplace_purchase" },
      }, {
        onReadyForServerApproval: async (paymentId) => {
          try {
            await axiosClient.post("/marketplace-payments/pi/approve", { paymentId });
          } catch (e: any) {
            setError(e?.response?.data?.error || "Pi payment approval failed");
            throw e;
          }
        },
        onReadyForServerCompletion: async (paymentId, txid) => {
          try {
            await axiosClient.post("/marketplace-payments/pi/complete", { paymentId, txid });
            setMessage("Pi payment confirmed by Pi Network.");
            await load();
            onUpdated();
          } catch (e: any) {
            setError(e?.response?.data?.error || "Pi has not confirmed this payment");
          } finally {
            setBusy(false);
          }
        },
        onCancel: () => { setMessage("Payment cancelled. No payment was recorded."); setBusy(false); },
        onError: (paymentError) => { setError(paymentError?.message || "Pi payment failed"); setBusy(false); },
      });
    } catch (e: any) {
      setError(e?.message || "Could not start Pi payment");
      setBusy(false);
    }
  };

  const submitTzsReference = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      await axiosClient.post("/marketplace-payments/tzs/reference", { orderId: order._id, operator, reference: reference.trim() });
      setReference("");
      setMessage("Payment reference submitted. The seller must confirm receipt after checking their mobile-money account.");
      await load(); onUpdated();
    } catch (e: any) { setError(e?.response?.data?.error || "Could not submit transaction reference"); }
    finally { setBusy(false); }
  };

  const completeOrder = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      await axiosClient.patch(`/marketplace-orders/${order._id}/status`, { status: "completed" });
      setMessage("Order marked completed.");
      onUpdated();
    } catch (e: any) { setError(e?.response?.data?.error || "Could not complete order"); }
    finally { setBusy(false); }
  };

  const confirmTzsReceipt = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      await axiosClient.post("/marketplace-payments/tzs/confirm", { orderId: order._id });
      setMessage("You confirmed receipt of the mobile-money payment.");
      await load(); onUpdated();
    } catch (e: any) { setError(e?.response?.data?.error || "Could not confirm payment"); }
    finally { setBusy(false); }
  };

  if (order.status !== "accepted") return null;

  return <section style={panel}>
    <h3 style={{ marginTop: 0 }}>Payment / Malipo</h3>
    <p><strong>Amount:</strong> {Number(order.listingSnapshot?.price || 0).toLocaleString()} {currency}</p>
    <p><strong>Payment status:</strong> {details?.paymentStatus || "Loading…"}</p>
    {error && <p role="alert" style={{ color: "#b00020" }}>{error}</p>}
    {message && <p role="status" style={{ color: "#155724" }}>{message}</p>}
    {details?.paymentStatus === "paid" && <><p><strong>Payment confirmed.</strong> {details.transactionId ? `Transaction: ${details.transactionId}` : "Mobile-money receipt confirmed by seller."}</p>{order.status === "accepted" && <button type="button" disabled={busy} onClick={() => void completeOrder()} style={{ marginTop: 8, padding: 11, background: "#d8aa35", border: 0, borderRadius: 6, fontWeight: 700 }}>Mark deal completed</button>}</>}
    {isBuyer && details?.paymentStatus !== "paid" && currency === "PI" && <button type="button" style={{ padding: 11, background: "#d8aa35", border: 0, borderRadius: 6, fontWeight: 700 }} disabled={busy} onClick={() => void startPiPayment()}>{busy ? "Processing…" : "Pay with Pi"}</button>}
    {isBuyer && details?.paymentStatus !== "paid" && currency === "TZS" && details?.paymentStatus !== "pending_seller_confirmation" && <>
      <p>Transfer the exact amount to the seller using the mobile-money number below. Then submit the transaction reference. Do not submit until you have completed the transfer.</p>
      <p><strong>Seller mobile number:</strong> {details?.sellerPhone || "Seller has not provided a phone number. Contact the seller in chat."}</p>
      {details?.sellerPhone && <form onSubmit={submitTzsReference}>
        <label>Mobile-money network</label>
        <select value={operator} onChange={(e) => setOperator(e.target.value)} style={field}>
          <option>M-Pesa</option><option>Airtel Money</option><option>Tigo Pesa</option>
        </select>
        <label>Transaction reference / Namba ya muamala</label>
        <input value={reference} onChange={(e) => setReference(e.target.value)} minLength={5} maxLength={80} required style={field} placeholder="Enter receipt/reference code" />
        <button type="submit" disabled={busy || !reference.trim()} style={{ padding: 11, background: "#d8aa35", border: 0, borderRadius: 6, fontWeight: 700 }}>{busy ? "Submitting…" : "Submit payment reference"}</button>
      </form>}
    </>}
    {details?.paymentStatus === "pending_seller_confirmation" && <p>Network: {details.paymentOperator}. Reference: {details.paymentReference}. Waiting for seller confirmation.</p>}
    {isSeller && details?.paymentStatus === "pending_seller_confirmation" && <button type="button" disabled={busy} onClick={() => void confirmTzsReceipt()} style={{ padding: 11, background: "#d8aa35", border: 0, borderRadius: 6, fontWeight: 700 }}>Confirm money received</button>}
    {currency !== "PI" && currency !== "TZS" && <p>Payment is not enabled for this listing currency. Contact the seller to agree on an accepted currency before proceeding.</p>}
    <p style={{ fontSize: 12, color: "#6b5a2a" }}>TZS mobile-money payments are paid directly to the seller, not held in GFAMOUS escrow. The seller must verify receipt before the order can be marked complete.</p>
  </section>;
}
