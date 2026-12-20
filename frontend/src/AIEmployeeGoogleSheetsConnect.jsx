import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";

const BOOKING_RULES = `Appointment availability rules:
- Before confirming a requested time, read the Date, Start Time and End Time columns in the Bookings tab.
- Check rows for the requested date.
- A conflict exists when an existing start time is earlier than the requested end time AND the existing end time is later than the requested start time.
- If a conflict exists, do not confirm that time; suggest another available slot.
- Recheck availability immediately before writing.
- Only use the three available columns: Date, Start Time and End Time.
- Do not claim a booking is confirmed unless the time has been successfully recorded.
- Use the business timezone and the appointment duration agreed with the customer.`;

export default function AIEmployeeGoogleSheetsConnect() {
  const [status, setStatus] = useState({ connected: false });
  const [busy, setBusy] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [template, setTemplate] = useState(null);
  const [rulesCopied, setRulesCopied] = useState(false);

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

  const createTemplate = async () => {
    setTemplateBusy(true); setMessage("");
    try { setTemplate(await api.createAppointmentBookingSheetTemplate()); }
    catch (error) { setMessage(error.message || "Could not create the booking template."); }
    finally { setTemplateBusy(false); }
  };

  const copyBookingRules = async () => {
    try {
      await navigator.clipboard.writeText(BOOKING_RULES);
      setRulesCopied(true);
      window.setTimeout(() => setRulesCopied(false), 1800);
    } catch {
      setMessage("Could not copy the booking rules. Please try again.");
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
        <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>Appointment booking template</div>
        <div style={{ fontSize: 11, color: "#64748b", margin: "4px 0 9px" }}>Create a one-tab Google Sheet. All AI Employee variants, including Pro and Sales, can check time clashes and add confirmed bookings.</div>
        <button type="button" disabled={templateBusy} onClick={createTemplate}
          style={{ border: 0, borderRadius: 8, padding: "9px 12px", background: "#16865a", color: "#fff", fontSize: 12, fontWeight: 750, cursor: templateBusy ? "wait" : "pointer", opacity: templateBusy ? .65 : 1 }}>
          {templateBusy ? "Creating template…" : "Create appointment booking sheet"}
        </button>
        {template && <div style={{ marginTop: 9, padding: 10, border: "1px solid #bbf7d0", borderRadius: 8, background: "#f0fdf4" }}>
          <div style={{ fontSize: 12, fontWeight: 750, color: "#166534" }}>Template created successfully</div>
          <a href={template.url} target="_blank" rel="noreferrer" style={{ display: "inline-block", marginTop: 5, color: "#166534", fontSize: 12, fontWeight: 700 }}>Open {template.title} ↗</a>
          <div style={{ fontSize: 10, color: "#475569", marginTop: 5 }}>One tab: Bookings · Date, Start Time, End Time</div>
        </div>}
        <div style={{ marginTop: 9, padding: 10, border: "1px solid #dbe3ee", borderRadius: 8, background: "#fff" }}>
          <div style={{ fontSize: 12, fontWeight: 750, color: "#0f172a" }}>Shared AI Employee booking instructions</div>
          <div style={{ fontSize: 10, lineHeight: 1.55, color: "#475569", marginTop: 5 }}>Check Date, Start Time and End Time for overlapping bookings. Recheck availability before recording a time.</div>
          <button type="button" onClick={copyBookingRules} style={{ marginTop: 8, border: "1px solid #cbd5e1", borderRadius: 7, padding: "7px 10px", background: "#fff", color: "#334155", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>{rulesCopied ? "Copied" : "Copy full booking rules"}</button>
        </div>
      </div>}
      {message && <div role="status" style={{ color: "#b91c1c", fontSize: 11, marginTop: 7 }}>{message}</div>}
    </section>
  );
}
