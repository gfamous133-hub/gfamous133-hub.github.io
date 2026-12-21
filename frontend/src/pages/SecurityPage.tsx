import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { axiosClient } from "../lib/axiosClient";
import TwoFactorChallenge from "../components/TwoFactorChallenge";

type SetupResponse = { secret: string; otpauthUrl: string; expiresInSeconds: number };
const panel: React.CSSProperties = { maxWidth: 680, margin: "28px auto", padding: 22, background: "#fff", border: "1px solid #d8aa35", borderRadius: 14, color: "#17243b" };
const button: React.CSSProperties = { background: "#10213b", color: "#fff", border: 0, borderRadius: 8, padding: "11px 16px", fontWeight: 700, cursor: "pointer" };
const field: React.CSSProperties = { display: "block", width: "100%", boxSizing: "border-box", padding: 12, margin: "8px 0 14px", border: "1px solid #d8aa35", borderRadius: 8, fontSize: 16 };

export default function SecurityPage() {
  const { user, signIn, isLoading, requiresTwoFactor, verifyTwoFactor } = useAuth();
  const [setup, setSetup] = useState<SetupResponse | null>(null);
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => { axiosClient.get("/user/me").then((response) => setEnabled(Boolean(response.data?.security?.twoFactorEnabled))).catch(() => setEnabled(false)); }, []);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const startSetup = async () => {
    setBusy(true); setMessage("");
    try { const response = await axiosClient.post("/user/2fa/setup"); setSetup(response.data); }
    catch (error: any) { setMessage(error?.response?.data?.message || "Imeshindikana kuanzisha 2FA. Hakikisha server imewekewa TOTP_ENCRYPTION_KEY."); }
    finally { setBusy(false); }
  };
  const enable = async () => {
    setBusy(true); setMessage("");
    try {
      const response = await axiosClient.post("/user/2fa/enable", { code });
      setEnabled(true); setRecoveryCodes(response.data.recoveryCodes || []); setSetup(null); setCode("");
      setMessage("2FA imewashwa. Hifadhi recovery codes hizi sehemu salama; hazitaonyeshwa tena.");
    } catch (error: any) { setMessage(error?.response?.data?.error || "Msimbo haujakubaliwa."); }
    finally { setBusy(false); }
  };
  const disable = async () => {
    setBusy(true); setMessage("");
    try { await axiosClient.post("/user/2fa/disable", { code }); setEnabled(false); setCode(""); setMessage("2FA imezimwa."); }
    catch (error: any) { setMessage(error?.response?.data?.error || "Imeshindikana kuzima 2FA."); }
    finally { setBusy(false); }
  };

  if (!user) return <><TwoFactorChallenge open={requiresTwoFactor} busy={isLoading} onVerify={verifyTwoFactor} /><main style={panel}><h1>Account security</h1><p>Ingia kwa Pi ili kusimamia ulinzi wa akaunti.</p><button style={button} onClick={() => void signIn()} disabled={isLoading}>Sign in with Pi</button><p><Link to="/">Rudi sokoni</Link></p></main></>;
  return <><TwoFactorChallenge open={requiresTwoFactor} busy={isLoading} onVerify={verifyTwoFactor} /><main style={panel}>
    <h1 style={{ marginTop: 0 }}>Account security</h1>
    <p>Account: <strong>@{user.username}</strong></p>
    <p>Two-factor authentication (TOTP) adds an Authenticator code after Pi sign-in.</p>
    {enabled === null ? <p>Loading security status…</p> : null}
    {enabled === false && !setup && <button style={button} onClick={() => void startSetup()} disabled={busy}>Set up Authenticator 2FA</button>}
    {setup && <section>
      <h2>1. Add this key to an Authenticator app</h2>
      <p>Use Google Authenticator, Microsoft Authenticator, or another TOTP app. Enter the key manually:</p>
      <code style={{ display: "block", overflowWrap: "anywhere", background: "#f5f5f5", padding: 12, borderRadius: 8 }}>{setup.secret}</code>
      <p><a href={setup.otpauthUrl}>Open Authenticator setup link</a> (if your app supports it).</p>
      <h2>2. Verify and enable</h2>
      <label htmlFor="totp-enable">Enter the current six-digit code</label>
      <input id="totp-enable" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" style={field} />
      <button style={button} disabled={busy || code.length !== 6} onClick={() => void enable()}>Verify and enable 2FA</button>
    </section>}
    {enabled === true && <section>
      <h2><span aria-hidden="true">✓ </span>2FA enabled</h2>
      {recoveryCodes.length > 0 && <div style={{ background: "#fff8e5", padding: 14, borderRadius: 8 }}>
        <strong>Recovery codes — save them now</strong>
        <p>Each code works once. Do not share them.</p>
        <pre style={{ whiteSpace: "pre-wrap", userSelect: "all" }}>{recoveryCodes.join("\n")}</pre>
        <button style={button} onClick={() => void navigator.clipboard?.writeText(recoveryCodes.join("\n"))}>Copy recovery codes</button>
      </div>}
      <h3>Disable 2FA</h3>
      <label htmlFor="totp-disable">Current Authenticator code</label>
      <input id="totp-disable" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" style={field} />
      <button style={{ ...button, background: "#8b2929" }} disabled={busy || code.length !== 6} onClick={() => void disable()}>Disable 2FA</button>
    </section>}
    {message && <p role="status" style={{ marginTop: 16, fontWeight: 700 }}>{message}</p>}
    <p style={{ marginTop: 24 }}><Link to="/">Back to marketplace</Link></p>
  </main></>;
}
