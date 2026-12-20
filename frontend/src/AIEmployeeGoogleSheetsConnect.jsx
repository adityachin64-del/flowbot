import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";

export default function AIEmployeeGoogleSheetsConnect() {
  const [status, setStatus] = useState({ connected: false });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");\n  const [templateBusy, setTemplateBusy] = useState(false);\n  const [template, setTemplate] = useState(null);

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await api.googleSheetsStatus());
    } catch (error) {
      setMessage(error.message || "Could not check Google Sheets connection.");
    }
  }, []);

  useEffect(() => {
    loadStatus();
    const onAuthChange = () => loadStatus();
    window.addEventListener("flowbot-auth-change", onAuthChange);
    return () => window.removeEventListener("flowbot-auth-change", onAuthChange);
  }, [loadStatus]);

  const createTemplate = async () => {\n    setTemplateBusy(true); setMessage("");\n    try { setTemplate(await api.createAppointmentBookingSheetTemplate()); }\n    catch (error) { setMessage(error.message || "Could not create the booking template."); }\n    finally { setTemplateBusy(false); }\n  };\n\n  const connect = async () => {
    setBusy(true);
    setMessage("");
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
              ? "Connected" + (status.account ? " as " + status.account : "") + ". AI Employee can work with your permitted spreadsheets."
              : "Connect Google to let AI Employee read and manage spreadsheet data."}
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
        <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>Appointment booking template</div>
        <div style={{ fontSize: 11, color: "#64748b", margin: "4px 0 9px" }}>Create a ready-to-use one-tab Google Sheet. AI Employee can check time clashes and add confirmed bookings.</div>
        <button type="button" disabled={templateBusy} onClick={createTemplate}
          style={{ border: 0, borderRadius: 8, padding: "9px 12px", background: "#16865a", color: "#fff", fontSize: 12, fontWeight: 750, cursor: templateBusy ? "wait" : "pointer", opacity: templateBusy ? .65 : 1 }}>
          {templateBusy ? "Creating template…" : "Create appointment booking sheet"}
        </button>
        {template && <div style={{ marginTop: 9, padding: 10, border: "1px solid #bbf7d0", borderRadius: 8, background: "#f0fdf4" }}>
          <div style={{ fontSize: 12, fontWeight: 750, color: "#166534" }}>Template created successfully</div>
          <a href={template.url} target="_blank" rel="noreferrer" style={{ display: "inline-block", marginTop: 5, color: "#166534", fontSize: 12, fontWeight: 700 }}>Open {template.title} ↗</a>
          <div style={{ fontSize: 10, color: "#475569", marginTop: 5 }}>Tab: Bookings · Columns: Booking ID, Date, Customer Name, Service, Start Time, End Time, Status</div>
        </div>}
      </div>}
      {message && <div role="status" style={{ color: "#b91c1c", fontSize: 11, marginTop: 7 }}>{message}</div>}
    </section>
  );
}
