import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";

export default function AIEmployeeGoogleSheetsConnect() {
  const [status, setStatus] = useState({ connected: false });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const loadStatus = useCallback(async () => {
    try { setStatus(await api.googleSheetsStatus()); }
    catch (error) { setMessage(error.message || "Could not check Google Sheets connection."); }
  }, []);

  useEffect(() => {
    loadStatus();
    const onAuthChange = () => loadStatus();
    window.addEventListener("flowbot-auth-change", onAuthChange);
    return () => window.removeEventListener("flowbot-auth-change", onAuthChange);
  }, [loadStatus]);

  const connect = async () => {
    setBusy(true); setMessage("");
    try {
      const result = await api.googleSheetsConnect();
      if (!result.url) throw new Error("Could not start Google authorization.");
      window.location.assign(result.url);
    } catch (error) {
      setMessage(error.message || "Could not connect Google Sheets.");
      setBusy(false);
    }
  };

  return (
    <section style={{ border: "1px solid #cbd5e1", background: "#f8fafc", borderRadius: 10, padding: 12, margin: "12px 0" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>Google Sheets connection</div>
          <div style={{ fontSize: 11, color: "#64748b", marginTop: 3 }}>
            {status.connected
              ? "Connected" + (status.account ? " as " + status.account : "") + ". AI Employee, AI Employee Pro and AI Sales Employee can read and edit your permitted spreadsheets."
              : "Connect Google to let AI Employee, AI Employee Pro and AI Sales Employee read and edit spreadsheet data."}
          </div>
        </div>
        <button type="button" disabled={busy} onClick={connect}
          style={{ border: 0, borderRadius: 8, padding: "9px 12px", background: status.connected ? "#475569" : "#16865a", color: "#fff", fontSize: 12, fontWeight: 750, cursor: busy ? "wait" : "pointer", opacity: busy ? .65 : 1 }}>
          {busy ? "Connecting…" : status.connected ? "Reconnect Google ↗" : "Connect Google Sheets ↗"}
        </button>
      </div>
      <div style={{ fontSize: 11, color: "#475569", lineHeight: 1.5, marginTop: 9 }}>
        After connecting, give instructions such as read, add, update, search or delete rows. Access follows the Google account you authorize.
      </div>
      {status.connected && <div style={{ borderTop: "1px solid #e2e8f0", marginTop: 12, paddingTop: 12 }}>
        <div style={{ fontSize: 12, fontWeight: 750, color: "#0f172a" }}>Use your own spreadsheet structure</div>
        <div style={{ fontSize: 11, lineHeight: 1.55, color: "#475569", marginTop: 5 }}>AI Employee reads the sheet and its description or PDF instructions, identifies the actual tab names and column headers, and maps information to matching columns. No fixed booking template or predefined column names are required. For availability checks, it uses the date and time fields that actually exist in your sheet.</div>
      </div>}
      {message && <div role="status" style={{ color: "#b91c1c", fontSize: 11, marginTop: 7 }}>{message}</div>}
    </section>
  );
}
