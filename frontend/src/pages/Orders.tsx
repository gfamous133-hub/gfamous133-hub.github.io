import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { axiosClient } from "../lib/axiosClient";
import { useAuth } from "../hooks/useAuth";
import OrderPaymentPanel from "../components/OrderPaymentPanel";
import TwoFactorChallenge from "../components/TwoFactorChallenge";

type Order = {
  _id: string;
  listingSnapshot?: { mineralType?: string; location?: string; price?: number; currency?: string };
  buyerUid: string;
  buyerUsername: string;
  sellerUid: string;
  sellerUsername: string;
  status: string;
  updatedAt: string;
};
type Message = { _id: string; senderUid: string; senderUsername: string; body: string; createdAt: string; messageType?: "user" | "system" };

const panel: React.CSSProperties = { border: "1px solid #e4d8b8", borderRadius: 12, background: "#fff" };
const button: React.CSSProperties = { background: "#10213b", color: "#fff", border: 0, borderRadius: 8, padding: "10px 14px", cursor: "pointer", fontWeight: 700 };

export default function OrdersPage() {
  const { user, isAuthenticated, signIn, isLoading, requiresTwoFactor, verifyTwoFactor } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [selected, setSelected] = useState<Order | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const requestedOrderId = new URLSearchParams(window.location.search).get("orderId");

  const loadOrders = useCallback(async () => {
    if (!isAuthenticated) { setLoadingOrders(false); return; }
    setLoadingOrders(true);
    try {
      const response = await axiosClient.get("/marketplace-orders/mine");
      const nextOrders = Array.isArray(response.data?.orders) ? response.data.orders : [];
      setOrders(nextOrders);
      setSelected((current) => current
        ? nextOrders.find((order: Order) => order._id === current._id) || current
        : current);
    } catch (e: any) { setError(e?.response?.data?.error || "Failed to load chats"); }
    finally { setLoadingOrders(false); }
  }, [isAuthenticated]);

  useEffect(() => { void loadOrders(); }, [loadOrders]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const heartbeat = () => { void axiosClient.post("/marketplace-presence/heartbeat").catch(() => undefined); };
    heartbeat();
    const timer = window.setInterval(heartbeat, 30000);
    return () => window.clearInterval(timer);
  }, [isAuthenticated]);

  const openConversation = useCallback(async (order: Order) => {
    setSelected(order);
    setError("");
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("orderId", order._id);
    window.history.replaceState({}, "", nextUrl.toString());
    try {
      const response = await axiosClient.get(`/marketplace-orders/${order._id}/messages`);
      setMessages(Array.isArray(response.data?.messages) ? response.data.messages : []);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load chat. Please try again.");
    }
  }, []);

  // A Chat button from a listing passes orderId, so open that exact chat immediately.
  useEffect(() => {
    if (!requestedOrderId || !orders.length) return;
    const target = orders.find((order) => order._id === requestedOrderId);
    if (target && selected?._id !== target._id) void openConversation(target);
    if (!target) setError("Chat request not found. Refresh your orders and try again.");
  }, [orders, requestedOrderId, selected?._id, openConversation]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const refresh = async () => {
      void loadOrders();
      if (!selected) return;
      try {
        const response = await axiosClient.get(`/marketplace-orders/${selected._id}/messages`);
        setMessages(Array.isArray(response.data?.messages) ? response.data.messages : []);
      } catch { /* Keep the last successfully loaded chat visible during temporary network loss. */ }
    };
    const timer = window.setInterval(() => { void refresh(); }, 5000);
    return () => window.clearInterval(timer);
  }, [isAuthenticated, loadOrders, selected]);

  const sendMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected || !draft.trim() || busy) return;
    setBusy(true); setError("");
    try {
      await axiosClient.post(`/marketplace-orders/${selected._id}/messages`, { body: draft.trim() });
      setDraft("");
      const response = await axiosClient.get(`/marketplace-orders/${selected._id}/messages`);
      setMessages(Array.isArray(response.data?.messages) ? response.data.messages : []);
      await loadOrders();
    } catch (e: any) { setError(e?.response?.data?.error || "Message could not be sent"); }
    finally { setBusy(false); }
  };

  const updateStatus = async (status: string) => {
    if (!selected) return;
    setBusy(true); setError("");
    try {
      await axiosClient.patch(`/marketplace-orders/${selected._id}/status`, { status });
      await loadOrders();
      setSelected((current) => current && current._id === selected._id ? { ...current, status } : current);
    } catch (e: any) { setError(e?.response?.data?.error || "Order update failed"); }
    finally { setBusy(false); }
  };

  const chatPartner = selected
    ? selected.buyerUid === user?.uid ? selected.sellerUsername : selected.buyerUsername
    : "";

  return <><TwoFactorChallenge open={requiresTwoFactor} busy={isLoading} onVerify={verifyTwoFactor} /><main style={{ maxWidth: 1120, margin: "0 auto", padding: 14, color: "#17243b", fontFamily: "Arial, sans-serif" }}>
    <p style={{ margin: "4px 0 12px" }}><Link to="/">← GFAMOUS Mineral Market</Link></p>
    <h1 style={{ margin: "8px 0 4px" }}>GFAMOUS Chat</h1>
    <p style={{ color: "#64748b", marginTop: 0 }}>Chat directly with the buyer or seller about a mineral listing.</p>
    {error && <p role="alert" style={{ color: "#a40018", background: "#fff0f0", border: "1px solid #e5aaaa", borderRadius: 8, padding: 11 }}>{error}</p>}
    {!isAuthenticated ? <section style={{ ...panel, padding: 16 }}><p>Sign in with Pi to open your chats.</p><button style={button} onClick={signIn} disabled={isLoading}>Sign in with Pi</button></section> :
      <div style={{ display: "grid", gridTemplateColumns: "minmax(240px, 0.85fr) minmax(0, 1.6fr)", gap: 12, alignItems: "stretch" }}>
        <section style={{ ...panel, overflow: "hidden" }}>
          <div style={{ padding: "14px 15px", background: "#10213b", color: "#fff" }}>
            <strong>Chats</strong><div style={{ fontSize: 12, opacity: .8, marginTop: 4 }}>Your buyer–seller conversations</div>
          </div>
          {loadingOrders && <p style={{ padding: 14 }}>Loading chats…</p>}
          {!loadingOrders && orders.length === 0 && <p style={{ padding: 14 }}>No chats yet. Open an approved mineral listing and tap Chat.</p>}
          {orders.map((order) => {
            const partner = order.buyerUid === user?.uid ? order.sellerUsername : order.buyerUsername;
            return <button key={order._id} onClick={() => void openConversation(order)} style={{ width: "100%", textAlign: "left", padding: 14, border: 0, borderBottom: "1px solid #eee", background: selected?._id === order._id ? "#fff5d9" : "#fff", cursor: "pointer", color: "#17243b" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><strong>{partner}</strong><small style={{ color: "#64748b" }}>{order.status}</small></div>
              <div style={{ marginTop: 5 }}>{order.listingSnapshot?.mineralType || "Mineral listing"}</div>
              <small style={{ color: "#64748b" }}>{order.listingSnapshot?.location || "Location not provided"}</small>
            </button>;
          })}
        </section>
        <section style={{ ...panel, overflow: "hidden", display: "flex", flexDirection: "column", minHeight: 540 }}>
          {!selected ? <div style={{ margin: "auto", padding: 24, textAlign: "center", color: "#64748b" }}>
            <div style={{ fontSize: 42, marginBottom: 10 }}>💬</div>
            <strong>Select a chat</strong><p>Choose a buyer or seller to start messaging.</p>
          </div> : <>
            <header style={{ padding: "13px 15px", background: "#10213b", color: "#fff" }}>
              <strong>{chatPartner}</strong>
              <div style={{ fontSize: 12, opacity: .85, marginTop: 4 }}>{selected.listingSnapshot?.mineralType || "Mineral listing"} · {selected.status}</div>
            </header>
            {user?.uid && <div style={{ padding: "10px 12px", borderBottom: "1px solid #eee" }}><OrderPaymentPanel order={selected} currentUid={user.uid} onUpdated={() => void loadOrders()} /></div>}
            <div aria-live="polite" style={{ flex: 1, minHeight: 250, maxHeight: 440, overflowY: "auto", padding: 14, background: "#efe9dc" }}>
              {messages.length === 0 && <p style={{ textAlign: "center", color: "#64748b", marginTop: 40 }}>No messages yet. Send a message to start this chat.</p>}
              {messages.map((message) => {
                const mine = message.senderUid === user?.uid;
                return <div key={message._id} style={{ display: "flex", justifyContent: message.messageType === "system" ? "center" : mine ? "flex-end" : "flex-start", margin: "7px 0" }}>
                  <div style={{ maxWidth: "82%", padding: "9px 12px", borderRadius: message.messageType === "system" ? 10 : mine ? "12px 12px 3px 12px" : "12px 12px 12px 3px", background: message.messageType === "system" ? "#fff7df" : mine ? "#fce8a8" : "#fff", border: "1px solid #e5dcc8", boxShadow: "0 1px 1px #0000000a" }}>
                    {message.messageType !== "system" && <strong style={{ fontSize: 12, color: "#8a641c" }}>{mine ? "You" : message.senderUsername}</strong>}
                    <p style={{ margin: "4px 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{message.body}</p>
                    <small style={{ display: "block", textAlign: "right", color: "#64748b", fontSize: 10 }}>{new Date(message.createdAt).toLocaleString()}</small>
                  </div>
                </div>;
              })}
            </div>
            <form onSubmit={sendMessage} style={{ display: "flex", gap: 8, padding: 10, background: "#f8f8f8", borderTop: "1px solid #eee" }}>
              <textarea aria-label="Write a message" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} required placeholder="Type a message…" style={{ flex: 1, minHeight: 46, maxHeight: 110, resize: "vertical", padding: 11, border: "1px solid #ddd", borderRadius: 22, boxSizing: "border-box", font: "inherit" }} />
              <button type="submit" style={{ ...button, alignSelf: "flex-end", borderRadius: 22, background: "#b8860b", minWidth: 74 }} disabled={busy || !draft.trim()}>{busy ? "…" : "Send"}</button>
            </form>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "0 12px 12px" }}>
              {selected.status === "requested" && selected.sellerUid === user?.uid && <><button style={button} disabled={busy} onClick={() => void updateStatus("accepted")}>Accept request</button><button style={{ ...button, background: "#8b2929" }} disabled={busy} onClick={() => void updateStatus("rejected")}>Decline</button></>}
              {selected.status === "requested" && selected.buyerUid === user?.uid && <button style={{ ...button, background: "#8b2929" }} disabled={busy} onClick={() => void updateStatus("cancelled")}>Cancel request</button>}
            </div>
          </>}
        </section>
      </div>}
    <style>{`@media (max-width: 700px) { main > div { grid-template-columns: 1fr !important; } main > div > section:last-child { min-height: 68vh !important; } }`}</style>
  </main></>;
}
