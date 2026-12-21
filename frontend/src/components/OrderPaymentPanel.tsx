import { useEffect, useState } from "react";
import { axiosClient } from "../lib/axiosClient";

type PaymentOrder = {
  _id: string;
  buyerUid: string;
  sellerUid: string;
  status: string;
  buyerConfirmedAt?: string | Date;
  sellerConfirmedAt?: string | Date;
  listingSnapshot?: { mineralType?: string; location?: string; price?: number; currency?: string; askingPrice?: number; askingCurrency?: string; gcvUsdPerPi?: number };
};
type Details = { paymentStatus: string; paymentsEnabled?: boolean; transactionId?: string; askingPrice?: number; askingCurrency?: string; gcvUsdPerPi?: number };
type PaymentReceipt = { receiptNumber: string; orderId: string; transactionId: string; buyerUid?: string; sellerUid?: string; buyerUsername?: string; sellerUsername?: string; mineralType?: string; location?: string; weight?: number | null; weightUnit?: string; amountPi: number; status: string; issuedAt: string | Date };

const panel: React.CSSProperties = { marginTop: 14, padding: 14, border: "1px solid #d8aa35", borderRadius: 9, background: "#fff9e8" };
function formatMoney(amount: number, currency: string) {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: currency === "UGX" || currency === "TZS" ? 0 : 2 }).format(amount); }
  catch { return `${amount.toLocaleString()} ${currency}`; }
}

export default function OrderPaymentPanel({ order, currentUid, onUpdated }: { order: PaymentOrder; currentUid: string; onUpdated: () => void }) {
  const [details, setDetails] = useState<Details | null>(null);
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const isBuyer = order.buyerUid === currentUid;
  const pricePi = Number(order.listingSnapshot?.price || 0);
  const paymentMemo = `GFAMOUS mineral order ${order._id}`;

  const load = async () => {
    try {
      const response = await axiosClient.get(`/marketplace-payments/details/${order._id}`);
      setDetails(response.data);
      if (response.data?.paymentStatus === "paid") {
        try { const receiptResponse = await axiosClient.get(`/marketplace-payments/receipt/${order._id}`); setReceipt(receiptResponse.data); }
        catch { setReceipt(null); }
      } else { setReceipt(null); }
    } catch (e: any) { setError(e?.response?.data?.error || "Could not load payment details"); }
  };
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(); }, 60000);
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
        memo: paymentMemo,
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
          } catch (e: any) {
            setError(e?.response?.data?.error || "Pi haijathibitisha malipo haya.");
            // Reject the callback promise so Pi SDK can retry server completion.
            throw e;
          }
        },
        onCancel: () => { setMessage("Malipo yameghairiwa. Hakuna Pi iliyorekodiwa."); setBusy(false); },
        onError: (paymentError) => { setError(paymentError?.message || "Pi payment failed"); setBusy(false); },
      });
    } catch (e: any) { setError(e?.message || "Could not start Pi payment"); setBusy(false); }
  };

  const printReceipt = () => {
    if (!receipt) return;
    const popup = window.open("", "_blank", "width=720,height=800");
    if (!popup) { setError("Ruhusu pop-up ili kufungua risiti."); return; }
    const safe = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (char) => { const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }; return entities[char] || char; });
    const issued = new Date(receipt.issuedAt).toLocaleString();
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${safe(receipt.receiptNumber)}</title><style>body{font-family:Arial,sans-serif;max-width:680px;margin:32px auto;padding:24px;color:#222}h1{color:#9a6c08}table{width:100%;border-collapse:collapse}td{padding:10px;border-bottom:1px solid #ddd}td:first-child{font-weight:bold;width:42%}.verified{color:#16723b;font-weight:bold}@media print{button{display:none}}</style></head><body><h1>GFAMOUS MINERAL MARKET</h1><h2>Payment receipt / Risiti ya malipo</h2><p class="verified">PAID · VERIFIED BY PI NETWORK</p><table><tr><td>Receipt number</td><td>${safe(receipt.receiptNumber)}</td></tr><tr><td>Order ID</td><td>${safe(receipt.orderId)}</td></tr><tr><td>Pi transaction ID</td><td>${safe(receipt.transactionId)}</td></tr><tr><td>Buyer</td><td>${safe(receipt.buyerUsername || receipt.buyerUid)}</td></tr><tr><td>Seller</td><td>${safe(receipt.sellerUsername || receipt.sellerUid)}</td></tr><tr><td>Mineral</td><td>${safe(receipt.mineralType)}</td></tr><tr><td>Location</td><td>${safe(receipt.location)}</td></tr><tr><td>Weight</td><td>${safe(receipt.weight ?? "Not recorded")} ${safe(receipt.weightUnit)}</td></tr><tr><td>Amount paid</td><td>${safe(receipt.amountPi)} π</td></tr><tr><td>Date issued</td><td>${safe(issued)}</td></tr></table><p>This receipt confirms Pi payment verification. It is not proof of mineral inspection, ownership transfer, or physical handover.</p><button onclick="window.print()">Print / Save as PDF</button></body></html>`);
    popup.document.close();
  };

  const completeOrder = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await axiosClient.patch(`/marketplace-orders/${order._id}/status`, { status: "completed" });
      setMessage(response.data?.status === "completed"
        ? "Mnunuzi na muuzaji wote wamethibitisha makabidhiano. Oda imekamilika."
        : "Uthibitisho wako umehifadhiwa. Upande mwingine pia uthibitishe makabidhiano ili oda ikamilike.");
      onUpdated();
    } catch (e: any) { setError(e?.response?.data?.error || "Could not complete order"); }
    finally { setBusy(false); }
  };

  if (order.status !== "accepted") return null;
  if (String(order.listingSnapshot?.currency).toUpperCase() !== "PI") return <section style={panel}><h3 style={{ marginTop: 0 }}>Pi payment required</h3><p>This is an older order priced in another currency. It cannot be paid or completed in the Pi-only marketplace. The seller must publish a new listing with a Pi price.</p></section>;
  return <section style={panel}>
    <h3 style={{ marginTop: 0 }}>Payment / Malipo</h3>
    <p style={{ marginBottom: 4 }}><strong>Bei ya kulipa:</strong></p>
    <div style={{ fontSize: 25, fontWeight: 800, color: "#9a6c08" }}>{pricePi.toLocaleString(undefined, { maximumFractionDigits: 7 })} π</div>
    <div style={{ fontSize: 14, color: "#555", marginTop: 7 }}>
      {details?.askingPrice && details?.askingCurrency && (
        <div>Bei ya muuzaji / Seller price: <strong>{formatMoney(details.askingPrice, details.askingCurrency)}</strong></div>
      )}
      <small>Imehesabiwa kwa GCV: USD {(details?.gcvUsdPerPi || 314159).toLocaleString()} = 1 π. GCV ni thamani ya jamii, si kiwango rasmi kilichohakikishwa.</small>
    </div>
    <div style={{ marginTop: 9, padding: 10, background: "#fff", border: "1px solid #ead9a9", borderRadius: 7 }}>
      <strong>Payment memo / Kumbukumbu ya malipo:</strong>
      <div style={{ marginTop: 4, fontFamily: "monospace", overflowWrap: "anywhere" }}>{paymentMemo}</div>
      <small style={{ color: "#666" }}>Memo hii inatumika kuitambua oda hii kwenye malipo ya Pi. / This memo identifies this order in the Pi payment.</small>
    </div>
    <div role="note" style={{ marginTop: 10, padding: 11, border: "1px solid #d98b22", borderRadius: 8, background: "#fff2d8", color: "#70420a", fontSize: 13 }}>
      <strong>Important safety notice / Tahadhari:</strong>
      <p style={{ margin: "5px 0 0" }}>GFAMOUS currently verifies Pi payment status through Pi Network, but it does not hold Pi in escrow and cannot guarantee a refund if a seller is dishonest. Inspect the actual mineral, confirm weight and purity with an independent expert, verify ownership and agree on safe handover before paying. Do not rely on photos or a seller badge alone.</p>
      <p style={{ margin: "5px 0 0" }}>GFAMOUS inathibitisha hali ya malipo kupitia Pi Network, lakini kwa sasa haihifadhi Pi kwenye escrow wala haihakikishi kurejesha fedha ukitapeliwa. Kagua madini halisi, uzito, ubora na umiliki kwa mtaalamu huru kabla ya kulipa. Usitegemee picha au beji ya muuzaji pekee.</p>
    </div>
    <p><strong>Payment status:</strong> {details?.paymentStatus || "Loading…"}</p>
    {error && <p role="alert" style={{ color: "#b00020" }}>{error}</p>}
    {message && <p role="status" style={{ color: "#155724" }}>{message}</p>}
    {details?.paymentStatus === "paid" && <>
      <p><strong>Pi payment confirmed.</strong> {details.transactionId ? `Transaction: ${details.transactionId}` : ""}</p>
      {receipt ? <div style={{ margin: "10px 0", padding: 12, background: "#fff", border: "1px solid #b7d7bd", borderRadius: 8 }}>
        <strong style={{ color: "#176b35" }}>Official payment receipt · PAID VERIFIED</strong>
        <p style={{ margin: "6px 0" }}>Receipt No: <strong>{receipt.receiptNumber}</strong></p>
        <p style={{ margin: "4px 0", fontSize: 13 }}>Transaction ID: <span style={{ overflowWrap: "anywhere" }}>{receipt.transactionId}</span></p>
        <p style={{ margin: "4px 0", fontSize: 13 }}>Amount: <strong>{receipt.amountPi.toLocaleString(undefined, { maximumFractionDigits: 7 })} π</strong> · {new Date(receipt.issuedAt).toLocaleString()}</p>
        <button type="button" onClick={printReceipt} style={{ marginTop: 7, padding: 9, background: "#d8aa35", border: 0, borderRadius: 6, fontWeight: 700 }}>View / Print receipt (PDF)</button>
      </div> : <p style={{ fontSize: 13 }}>Risiti inatayarishwa / Receipt is being prepared. Refresh this order shortly.</p>}
      {order.status === "accepted" && <div style={{ marginTop: 10, fontSize: 13 }}>
        <p>Handover confirmations: Buyer {order.buyerConfirmedAt ? "✓" : "pending"} · Seller {order.sellerConfirmedAt ? "✓" : "pending"}</p>
        {!(isBuyer ? order.buyerConfirmedAt : order.sellerConfirmedAt) && <button type="button" disabled={busy} onClick={() => void completeOrder()} style={{ marginTop: 8, padding: 11, background: "#d8aa35", border: 0, borderRadius: 6, fontWeight: 700 }}>Confirm mineral handover</button>}
        {(isBuyer ? order.buyerConfirmedAt : order.sellerConfirmedAt) && <p>You have confirmed handover. Waiting for the other party.</p>}
      </div>}
    </>}
    {isBuyer && details?.paymentStatus !== "paid" && details?.paymentsEnabled === true && <button type="button" style={{ padding: 11, background: "#d8aa35", border: 0, borderRadius: 6, fontWeight: 700 }} disabled={busy || String(order.listingSnapshot?.currency).toUpperCase() !== "PI"} onClick={() => void startPiPayment()}>{busy ? "Processing…" : "Pay with Pi π"}</button>}
    {isBuyer && details?.paymentStatus !== "paid" && details?.paymentsEnabled !== true && <p role="status" style={{ padding: 10, borderRadius: 7, background: "#fff0d6", color: "#754500" }}>Malipo ya Pi yamesitishwa kwa muda hadi mfumo wa kulipa wauzaji uwe tayari. Hakuna malipo mapya yanayopaswa kuanzishwa kwa sasa. / Pi checkout is temporarily disabled until seller settlement is configured.</p>}
    {isBuyer && details?.paymentStatus !== "paid" && details?.paymentsEnabled === true && <details style={{ marginTop: 12, padding: 12, background: "#fff", border: "1px solid #ead9a9", borderRadius: 8 }}>
      <summary style={{ cursor: "pointer", fontWeight: 700, color: "#76520b" }}>Jinsi ya kulipia / How to pay</summary>
      <ol style={{ paddingLeft: 21, lineHeight: 1.55 }}>
        <li>Hakikisha muuzaji amekubali ombi lako la oda na kiasi cha Pi hapo juu ni sahihi.</li>
        <li>Bonyeza <strong>Pay with Pi π</strong>. Dirisha la malipo la Pi litafunguka ndani ya Pi Browser.</li>
        <li>Kagua kiasi cha Pi, maelezo ya malipo na akaunti inayoombwa kupokea malipo.</li>
        <li>Ukiwa umeridhika, thibitisha na saini malipo ndani ya Pi Wallet. Unaweza kughairi kama kuna taarifa isiyo sahihi.</li>
        <li>Subiri dirisha lifunge na GFAMOUS ionyeshe <strong>paid / malipo yamethibitishwa</strong>. Usifunge ukurasa au kujaribu kulipa mara ya pili wakati inachakata.</li>
        <li>Endelea kuwasiliana na muuzaji kwenye Chat ili kupanga ukaguzi na makabidhiano ya madini.</li>
      </ol>
      <p style={{ marginBottom: 4, fontWeight: 700 }}>English guide</p>
      <ol style={{ paddingLeft: 21, lineHeight: 1.55 }}>
        <li>Wait until the seller accepts your order and check the Pi amount.</li>
        <li>Tap <strong>Pay with Pi π</strong> to open the Pi payment window.</li>
        <li>Review the amount and payment details carefully.</li>
        <li>Confirm and sign inside Pi Wallet only if everything is correct.</li>
        <li>Wait for GFAMOUS to show <strong>paid / payment confirmed</strong> before proceeding.</li>
        <li>Use Chat to arrange inspection and handover with the seller.</li>
      </ol>
      <p role="note" style={{ color: "#a40018", fontSize: 13, marginBottom: 0 }}><strong>Usalama:</strong> Usitume Pi kwa anwani ya wallet kwa mkono nje ya kitufe hiki. GFAMOUS haitakuomba wallet passphrase, private key au seed phrase. / Never pay manually outside this button or share your wallet passphrase, private key, or seed phrase.</p>
    </details>}
    {!isBuyer && details?.paymentsEnabled !== true && details?.paymentStatus !== "paid" && <p role="status" style={{ padding: 10, borderRadius: 7, background: "#fff0d6", color: "#754500" }}>Malipo na payout kwa muuzaji bado havijawashwa. Usikabidhi madini kwa kutegemea malipo ya GFAMOUS hadi mfumo uthibitishwe. / Seller settlement is not enabled. Do not hand over minerals expecting a GFAMOUS payment until the payout flow is verified.</p>}
    {!isBuyer && details?.paymentsEnabled === true && <details style={{ marginTop: 12, padding: 12, background: "#fff", border: "1px solid #ead9a9", borderRadius: 8 }}>
      <summary style={{ cursor: "pointer", fontWeight: 700, color: "#76520b" }}>Maelekezo kwa muuzaji / Seller guide</summary>
      <ol style={{ paddingLeft: 21, lineHeight: 1.55 }}>
        <li>Jibu maswali ya mnunuzi kwenye Chat na hakikisha maelezo ya madini, picha, uzito na eneo ni sahihi.</li>
        <li>Baada ya kukubali oda, mnunuzi atalipa kupitia kitufe cha <strong>Pay with Pi π</strong>.</li>
        <li>Subiri hali ibadilike kuwa <strong>paid / malipo yamethibitishwa</strong>. Ujumbe wa mnunuzi au picha ya screenshot si uthibitisho wa malipo.</li>
        <li>Baada ya kuthibitisha malipo, panga ukaguzi na makabidhiano kupitia Chat.</li>
        <li>Weka oda kuwa imekamilika tu baada ya makubaliano na makabidhiano kukamilika.</li>
      </ol>
    </details>}
    <p style={{ fontSize: 12, color: "#6b5a2a", marginBottom: 0 }}>Malipo ya Pi yatawashwa tu baada ya mfumo wa kulipa wauzaji kuthibitishwa. Kiasi kinachoonyeshwa ni makadirio ya GCV ya jamii, si kiwango rasmi cha Pi Core Team.</p>
  </section>;
}
