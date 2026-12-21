import { useState } from "react";
type Props = { open: boolean; busy?: boolean; onVerify: (code: string) => Promise<boolean> };
export default function TwoFactorChallenge({ open, busy = false, onVerify }: Props) {
  const [code, setCode] = useState("");
  if (!open) return null;
  return <div role="dialog" aria-modal="true" aria-labelledby="two-factor-title" style={{ position: "fixed", inset: 0, zIndex: 1200, background: "rgba(8,15,28,.82)", display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}>
    <form onSubmit={(event) => { event.preventDefault(); void onVerify(code).then((ok) => { if (ok) setCode(""); }); }} style={{ width: "100%", maxWidth: 420, background: "#fff", borderRadius: 14, padding: 22, color: "#17243b" }}>
      <h2 id="two-factor-title">Authenticator verification</h2>
      <p>Ingiza msimbo wa tarakimu 6 kutoka Authenticator app. Unaweza pia kutumia recovery code ya matumizi moja.</p>
      <input autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.trim().toUpperCase().slice(0, 10))} aria-label="Authenticator or recovery code" style={{ width: "100%", boxSizing: "border-box", padding: 13, border: "1px solid #d8aa35", borderRadius: 8, fontSize: 18, letterSpacing: 2, marginBottom: 14 }} />
      <button type="submit" disabled={busy || code.length < 6} style={{ width: "100%", background: "#10213b", color: "#fff", border: 0, borderRadius: 8, padding: 13, fontWeight: 700 }}>Verify and continue</button>
    </form>
  </div>;
}
