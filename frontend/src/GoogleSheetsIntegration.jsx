import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";

const card = { background: "#f8fafc", border: "1px solid #dbe3ee", borderRadius: 11, padding: 12, marginBottom: 10 };
const button = { border: 0, borderRadius: 8, padding: "9px 12px", background: "#16865A", color: "#fff", fontWeight: 750, cursor: "pointer", fontSize: 12 };
export default function GoogleSheetsIntegration() {
  const [status, setStatus] = useState({ connected: false });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    try { setStatus(await api.googleSheetsStatus()); }
    catch (error) { setMessage(error.message); }
  }, []);
  useEffect(() => {
    load();
    if (new URLSearchParams(window.location.search).get("googleSheets") === "connected") {
      setMessage("Google account connected successfully.");
      window.history.replaceState({}, "", window.location.pathname);
      load();
    }
    const refresh = () => load();
    window.addEventListener("flowbot-auth-change", refresh);
    return () => window.removeEventListener("flowbot-auth-change", refresh);
  }, [load]);
  const connect = async () => {
    setBusy(true); setMessage("");
    try { const data = await api.googleSheetsConnect(); if (!data.url) throw new Error("Could not start Google authorization."); window.location.assign(data.url); }
    catch (error) { setMessage(error.message); setBusy(false); }
  };
  const disconnect = async () => {
    if (!window.confirm("Disconnect your Google account from FlowBot?")) return;
    setBusy(true); setMessage("");
    try { await api.googleSheetsDisconnect(); setStatus({ connected: false }); setMessage("Google account disconnected."); }
    catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  };
  return <section style={card}>
    <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 7 }}>
      <span style={{ fontSize: 25 }}>📊</span>
      <div><div style={{ fontSize: 14, fontWeight: 850, color: "#0f172a" }}>Google Sheets</div>
        <div style={{ fontSize: 11, color: "#64748b" }}>Save WhatsApp leads, search records and update rows automatically.</div></div>
    </div>
    {status.connected ? <>
      <div style={{ fontSize: 12, color: "#166534", margin: "8px 0" }}>● Connected {status.account ? "as " + status.account : ""}</div>
      <button type="button" style={{ ...button, background: "#475569" }} disabled={busy} onClick={disconnect}>Disconnect Google account</button>
    </> : <button type="button" style={{ ...button, opacity: busy ? .65 : 1 }} disabled={busy} onClick={connect}>{busy ? "Connecting…" : "Connect Google Account ↗"}</button>}
    <div style={{ marginTop: 10, fontSize: 11, color: "#475569", lineHeight: 1.65 }}>
      After connecting, add a Google Sheets block to your flow and paste the spreadsheet link. Make sure the first row contains your column headers.
    </div>
    {message && <div role="status" style={{ marginTop: 8, padding: 8, borderRadius: 7, background: "#ecfdf5", color: "#166534", fontSize: 11 }}>{message}</div>}
  </section>;
}
