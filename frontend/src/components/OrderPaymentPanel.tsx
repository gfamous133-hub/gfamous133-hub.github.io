import { useEffect, useState } from "react";
import { axiosClient } from "../lib/axiosClient";

type PaymentOrder = {
  _id: string;
  buyerUid: string;
  sellerUid: string;
  status: string;
  listingSnapshot?: { mineralType?: string; location?: string; price?: number; currency?: string };
};
type Details = { paymentStatus: string; transactionId?: string };
type Rates = { piUsd: number; rates: Record<string, number>; updatedAt: string; stale?: boolean };

const panel: React.CSSProperties = { marginTop: 14, padding: 14, border: "1px solid #d8aa35", borderRadius: 9, background: "#fff9e8" };
const localCurrencyByCountry: Record<string, string> = {
  tanzania: "TZS", kenya: "KES", uganda: "UGX", rwanda: "RWF", burundi: "BIF",
  "democratic republic of the congo": "CDF", zambia: "ZMW", malawi: "MWK",
  mozambique: "MZN", "south africa": "ZAR", nigeria: "NGN", ghana: "GHS",
  ethiopia: "ETB", "united states": "USD", usa: "USD", canada: "CAD",
  "united kingdom": "GBP", uk: "GBP", france: "EUR", germany: "EUR",
  spain: "EUR", portugal: "EUR", china: "CNY", india: "INR", japan: "JPY",
  australia: "AUD", "united arab emirates": "AED",
};
function getLocalCurrency(location?: string) {
  const value = String(location || "").toLowerCase();
  const match = Object.entries(localCurrencyByCountry).find(([country]) => value.includes(country));
  return match?.[1] || "USD";
}
function formatMoney(amount: number, currency: string) {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: currency === "UGX" || currency === "TZS" ? 0 : 2 }).format(amount); }
  catch { return `${amount.toLocaleString()} ${currency}`; }
}

export default function OrderPaymentPanel({ order, currentUid, onUpdated }: { order: PaymentOrder; currentUid: string; onUpdated: () => void }) {
  const [details, setDetails] = useState<Details | null>(null);
  const [rates, setRates] = useState<Rates | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const isBuyer = order.buyerUid === currentUid;
  const pricePi = Number(order.listingSnapshot?.price || 0);
  const localCurrency = getLocalCurrency(order.listingSnapshot?.location);

  const load = async () => {
    try {
      const response = await axiosClient.get(`/marketplace-payments/details/${order._id}`);
      setDetails(response.data);
    } catch (e: any) { setError(e?.response?.data?.error || "Could not load payment details"); }
  };
  const loadRates = async () => {
    try {
      const response = await axiosClient.get("/marketplace-payments/rates");
      setRates(response.data);
    } catch { setRates(null); }
  };

  useEffect(() => {
    void load(); void loadRates();
    const timer = window.setInterval(() => { void load(); void loadRates(); }, 60000);
    return () => window.clearInterval(timer);
  }, [order._id]);

  const startPiPayment = async () => {
    if (String(order.listingSnapshot?.currency).toUpperCase() !== "PI" || !Number.isFinite(pricePi) || pricePi <= 0) {
      setError("Oda hii haina bei halali ya Pi. Muuzaji anatakiwa kusasisha tangazo.");
      return;
    }
    if (!window.Pi?.createPayment) {
      setError("Pi SDK haipatikani. Fungua GFAMOUS ndani ya Pi Browser.");
      return;
    }
    setBusy(true); setError(""); setMessage("");
    try {
      await window.Pi.createPayment({
        amount: pricePi,
        memo: `GFAMOUS mineral order ${order._id}`,
        metadata: { orderId: order._id, purpose: "mineral_marketplace_purchase" },
      }, {
        onReadyForServerApproval: async (paymentId) => {
          try { await axiosClient.post("/marketplace-payments/pi/approve", { paymentId }); }
          catch (e: any) { setError(e?.response?.data?.error || "Pi payment approval failed"); throw e; }
        },
        onReadyForServerCompletion: async (paymentId, txid) => {
          try {
            await axiosClient.post("/marketplace-payments/pi/complete", { paymentId, txid });
            setMessage("Malipo yamethibitishwa na Pi Network.");
            await load(); onUpdated();
          } catch (e: any) { setError(e?.response?.data?.error || "Pi haijathibitisha malipo haya."); }
          finally { setBusy(false); }
        },
        onCancel: () => { setMessage("Malipo yameghairiwa. Hakuna Pi iliyorekodiwa."); setBusy(false); },
        onError: (paymentError) => { setError(paymentError?.message || "Pi payment failed"); setBusy(false); },
      });
    } catch (e: any) { setError(e?.message || "Could not start Pi payment"); setBusy(false); }
  };

  const completeOrder = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      await axiosClient.patch(`/marketplace-orders/${order._id}/status`, { status: "completed" });
      setMessage("Oda imekamilika.");
      onUpdated();
    } catch (e: any) { setError(e?.response?.data?.error || "Could not complete order"); }
    finally { setBusy(false); }
  };

  if (order.status !== "accepted") return null;
  if (String(order.listingSnapshot?.currency).toUpperCase() !== "PI") return <section style={panel}><h3 style={{ marginTop: 0 }}>Pi payment required</h3><p>This is an older order priced in another currency. It cannot be paid or completed in the Pi-only marketplace. The seller must publish a new listing with a Pi price.</p></section>;
  const usdValue = rates ? pricePi * rates.piUsd : null;
  const localRate = rates?.rates?.[localCurrency];
  const localValue = usdValue !== null && localRate ? usdValue * localRate : null;

  return <section style={panel}>
    <h3 style={{ marginTop: 0 }}>Payment / Malipo</h3>
    <p style={{ marginBottom: 4 }}><strong>Bei ya kulipa:</strong></p>
    <div style={{ fontSize: 25, fontWeight: 800, color: "#9a6c08" }}>{pricePi.toLocaleString(undefined, { maximumFractionDigits: 7 })} π</div>
    <div style={{ fontSize: 14, color: "#555", marginTop: 5 }}>
      {rates ? <>
        <div>≈ {formatMoney(usdValue || 0, "USD")}</div>
        <div>≈ {localValue !== null ? formatMoney(localValue, localCurrency) : "Local currency rate unavailable"}</div>
        <small>Indicative market conversion · Updated {new Date(rates.updatedAt).toLocaleString()}</small>
        {rates.stale && <small> · Showing last available rate</small>}
      </> : <small>Currency estimate temporarily unavailable. Pi price remains unchanged.</small>}
    </div>
    <p><strong>Payment status:</strong> {details?.paymentStatus || "Loading…"}</p>
    {error && <p role="alert" style={{ color: "#b00020" }}>{error}</p>}
    {message && <p role="status" style={{ color: "#155724" }}>{message}</p>}
    {details?.paymentStatus === "paid" && <>
      <p><strong>Pi payment confirmed.</strong> {details.transactionId ? `Transaction: ${details.transactionId}` : ""}</p>
      {order.status === "accepted" && <button type="button" disabled={busy} onClick={() => void completeOrder()} style={{ marginTop: 8, padding: 11, background: "#d8aa35", border: 0, borderRadius: 6, fontWeight: 700 }}>Mark deal completed</button>}
    </>}
    {isBuyer && details?.paymentStatus !== "paid" && <button type="button" style={{ padding: 11, background: "#d8aa35", border: 0, borderRadius: 6, fontWeight: 700 }} disabled={busy || String(order.listingSnapshot?.currency).toUpperCase() !== "PI"} onClick={() => void startPiPayment()}>{busy ? "Processing…" : "Pay with Pi π"}</button>}
    <p style={{ fontSize: 12, color: "#6b5a2a", marginBottom: 0 }}>Malipo yote hufanyika kwa Pi pekee. USD na sarafu ya eneo ni makadirio ya thamani, si njia nyingine za malipo wala bei ya kubadilisha Pi iliyohakikishwa.</p>
  </section>;
}
