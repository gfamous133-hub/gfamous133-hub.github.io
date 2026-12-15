import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { axiosClient } from "../lib/axiosClient";
import { useAuth } from "../hooks/useAuth";
import OrderPaymentPanel from "../components/OrderPaymentPanel";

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

const panel: React.CSSProperties = { border: "1px solid #d8aa35", borderRadius: 10, padding: 16, marginBottom: 14, background: "#fff" };
const button: React.CSSProperties = { background: "#10213b", color: "#fff", border: 0, borderRadius: 7, padding: "10px 14px", cursor: "pointer" };

export default function OrdersPage() {
  const { user, isAuthenticated, signIn, isLoading } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [selected, setSelected] = useState<Order | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingOrders, setLoadingOrders] = useState(true);

  const loadOrders = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingOrders(true);
    try {
      const response = await axiosClient.get("/marketplace-orders/mine");
      setOrders(Array.isArray(response.data?.orders) ? response.data.orders : []);
    } catch (e: any) { setError(e?.response?.data?.error || "Failed to load orders"); }
    finally { setLoadingOrders(false); }
  }, [isAuthenticated]);

  useEffect(() => { void loadOrders(); }, [loadOrders]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const heartbeat = () => {
      void axiosClient.post("/marketplace-presence/heartbeat").catch(() => undefined);
    };
    heartbeat();
    const timer = window.setInterval(heartbeat, 30000);
    return () => window.clearInterval(timer);
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const refresh = async () => {
      void loadOrders();
      if (!selected) return;
      try {
        const response = await axiosClient.get(`/marketplace-orders/${selected._id}/messages`);
        setMessages(Array.isArray(response.data?.messages) ? response.data.messages : []);
      } catch {
        // Keep the last successfully loaded conversation visible during temporary network loss.
      }
    };
    const timer = window.setInterval(() => { void refresh(); }, 5000);
    return () => window.clearInterval(timer);
  }, [isAuthenticated, loadOrders, selected]);

  const openConversation = async (order: Order) => {
    setSelected(order);
    setError("");
    try {
      const response = await axiosClient.get(`/marketplace-orders/${order._id}/messages`);
      setMessages(Array.isArray(response.data?.messages) ? response.data.messages : []);
    } catch (e: any) { setError(e?.response?.data?.error || "Failed to load conversation"); }
  };

  const sendMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected || !draft.trim() || busy) return;
    setBusy(true); setError("");
    try {
      await axiosClient.post(`/marketplace-orders/${selected._id}/messages`, { body: draft.trim() });
      setDraft("");
      await openConversation(selected);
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

  return <main style={{ maxWidth: 1050, margin: "0 auto", padding: 18, color: "#17243b", fontFamily: "Arial, sans-serif" }}>
    <p><Link to="/">← GFAMOUS Mineral Market</Link></p>
    <h1>My in-app orders & conversations</h1>
    <p>Keep order requests and buyer–seller messages inside GFAMOUS. No payment is collected on this page yet.</p>
    {error && <p role="alert" style={{ color: "#b00020", background: "#fff0f0", border: "1px solid #d99", borderRadius: 8, padding: 12 }}>{error}</p>}
    {!isAuthenticated ? <section style={panel}><p>Sign in with Pi to view your orders and conversations.</p><button style={button} onClick={signIn} disabled={isLoading}>Sign in with Pi</button></section> : <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: 16 }}>
      <section>
        <h2>Order requests</h2>
        {loadingOrders && <p role="status">Loading your requests…</p>}
        {!loadingOrders && orders.length === 0 && <p>No order requests yet. Start by choosing “Chat with seller” on an approved mineral listing.</p>}
        {orders.map((order) => <button key={order._id} onClick={() => void openConversation(order)} style={{ ...panel, width: "100%", textAlign: "left", cursor: "pointer", color: "#17243b" }}>
          <strong>{order.listingSnapshot?.mineralType || "Mineral listing"}</strong>
          <p>{order.listingSnapshot?.location || "Location not provided"}</p>
          <p>{order.buyerUid === user?.uid ? `Seller: ${order.sellerUsername}` : `Buyer: ${order.buyerUsername}`}</p>
          <small>Status: {order.status}</small>
        </button>)}
      </section>
      <section style={panel}>
        <h2>Conversation</h2>
        {!selected ? <p>Select an order request to open its in-app conversation.</p> : <>
          <p><strong>{selected.listingSnapshot?.mineralType}</strong> · {selected.status}</p>
          {user?.uid && <OrderPaymentPanel order={selected} currentUid={user.uid} onUpdated={() => void loadOrders()} />}
          <div style={{ maxHeight: 380, overflowY: "auto", background: "#f7f7f7", padding: 10, borderRadius: 8 }}>
            {messages.map((message) => <div key={message._id} style={{ margin: "8px 0", padding: 10, background: message.messageType === "system" ? "#edf2f7" : message.senderUid === user?.uid ? "#fff1c7" : "#fff", borderRadius: 8, border: message.messageType === "system" ? "1px solid #d8aa35" : "1px solid #eee" }}>
              <strong>{message.senderUsername}</strong><p style={{ margin: "5px 0" }}>{message.body}</p><small>{new Date(message.createdAt).toLocaleString()}</small>
            </div>)}
          </div>
          <form onSubmit={sendMessage} style={{ marginTop: 12 }}>
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} required placeholder="Write a message inside GFAMOUS…" style={{ width: "100%", minHeight: 75, padding: 10, boxSizing: "border-box" }} />
            <button type="submit" style={{ ...button, opacity: busy || !draft.trim() ? 0.6 : 1 }} disabled={busy || !draft.trim()}>{busy ? "Sending…" : "Send message"}</button>
          </form>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
            {selected.status === "requested" && selected.sellerUid === user?.uid && <><button style={button} disabled={busy} onClick={() => void updateStatus("accepted")}>Accept request</button><button style={{ ...button, background: "#8b2929" }} disabled={busy} onClick={() => void updateStatus("rejected")}>Decline</button></>}
            {selected.status === "requested" && selected.buyerUid === user?.uid && <button style={{ ...button, background: "#8b2929" }} disabled={busy} onClick={() => void updateStatus("cancelled")}>Cancel request</button>}
            {selected.status === "accepted" && <small>Complete this order only after payment is confirmed by the system.</small> }
          </div>
        </>}
      </section>
    </div>}
  </main>;
}
