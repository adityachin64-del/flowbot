import React from "react";
import { api } from "./api.js";

// ============================================================
// Connect a WhatsApp number to a bot through Meta's own Embedded Signup popup.
//
// The customer clicks one button, Meta's dialog walks them through picking (or
// creating) a WhatsApp Business account and number — with coexistence, the number
// keeps working in the WhatsApp Business app too — and the dialog hands back a
// one-time code plus the chosen number's ids. Those go to the server, which turns
// the code into a token, subscribes our app to their account, and switches the bot
// live on that number. No access token is ever pasted by hand.
//
// What governs coexistence is the Embedded Signup *configuration* built in the Meta
// console (its id is META_ES_CONFIG_ID on the server); this page just opens it.
// ============================================================

const FB_SDK = "https://connect.facebook.net/en_US/sdk.js";

export default function EmbeddedSignup({ savedFlows = [] }) {
  const [config, setConfig] = React.useState(null);        // { appId, configId, graphVersion, configured }
  const [sdkReady, setSdkReady] = React.useState(false);
  const [botId, setBotId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [result, setResult] = React.useState(null);        // { botName, displayNumber, ... }
  // The popup reports the chosen number through a window message that can land
  // before OR after the login callback, so it is kept in a ref both can read.
  const sessionRef = React.useRef(null);

  React.useEffect(() => {
    let alive = true;
    api.whatsappEsConfig().then((c) => { if (alive) setConfig(c); }).catch((e) => setError(e.message));
    return () => { alive = false; };
  }, []);

  // Default the bot picker to the first saved bot.
  React.useEffect(() => {
    if (!botId && savedFlows.length) setBotId(savedFlows[0].id);
  }, [savedFlows, botId]);

  // Load the Facebook SDK once the app id is known.
  React.useEffect(() => {
    if (!config?.appId || !config?.configId) return;
    if (window.FB) { setSdkReady(true); return; }
    window.fbAsyncInit = () => {
      window.FB.init({ appId: config.appId, autoLogAppEvents: true, xfbml: false, version: config.graphVersion || "v21.0" });
      setSdkReady(true);
    };
    if (!document.getElementById("facebook-jssdk")) {
      const s = document.createElement("script");
      s.id = "facebook-jssdk"; s.async = true; s.defer = true; s.crossOrigin = "anonymous"; s.src = FB_SDK;
      document.body.appendChild(s);
    }
  }, [config]);

  // Capture the number ids the popup emits.
  React.useEffect(() => {
    const onMessage = (event) => {
      let host = "";
      try { host = new URL(event.origin).hostname; } catch { return; }
      if (!/(^|\.)facebook\.com$/.test(host)) return;
      try {
        const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (data?.type === "WA_EMBEDDED_SIGNUP" && data.data) sessionRef.current = data.data;
      } catch { /* not the message we want */ }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const finish = async (code) => {
    const session = sessionRef.current || {};
    setBusy(true); setError("");
    try {
      const res = await api.whatsappEsConnect({
        code,
        phoneNumberId: session.phone_number_id || "",
        wabaId: session.waba_id || "",
        flowId: botId,
      });
      setResult(res);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); sessionRef.current = null; }
  };

  const launch = () => {
    setError(""); setResult(null); sessionRef.current = null;
    if (!botId) { setError("Pick which bot this number should answer as."); return; }
    if (!window.FB) { setError("The sign-up library is still loading — try again in a moment."); return; }
    window.FB.login((response) => {
      const code = response?.authResponse?.code;
      if (!code) { setError("Sign-up was closed before it finished."); return; }
      finish(code);
    }, {
      config_id: config.configId,
      response_type: "code",
      override_default_response_type: true,
      extras: { sessionInfoVersion: 3 },
    });
  };

  const card = { background: "#fff", border: "1px solid #e5ebe6", borderRadius: 14, padding: 22, maxWidth: 640 };

  return <div className="fbw-page">
    <section style={card}>
      <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 8 }}>
        <span style={{ width: 38, height: 38, borderRadius: 11, display: "grid", placeItems: "center", background: "#e6f6ec", color: "#18703f", fontSize: 19 }}>◉</span>
        <div>
          <div style={{ fontSize: 17, fontWeight: 850, color: "#17301f" }}>Connect WhatsApp</div>
          <div style={{ fontSize: 11, color: "#87938a", marginTop: 2 }}>Link a WhatsApp Business number to a bot in one popup — no tokens to copy.</div>
        </div>
      </div>

      {!config && !error && <p style={{ fontSize: 12, color: "#78877d" }}>Loading…</p>}

      {config && !config.configured && <div style={{ marginTop: 10, padding: 14, borderRadius: 11, background: "#fffaf0", border: "1px solid #f0dfb8", fontSize: 11.5, color: "#8a7352", lineHeight: 1.7 }}>
        <b style={{ color: "#8a5a12" }}>Not switched on yet.</b> This needs three values set on the server before the popup can open:
        <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
          <li><code>META_APP_ID</code> — the Flowrun app id</li>
          <li><code>META_APP_SECRET</code> — the app secret (kept server-side only)</li>
          <li><code>META_ES_CONFIG_ID</code> — the Embedded Signup configuration id, built in the Meta app dashboard with <b>coexistence</b> turned on</li>
        </ul>
        Also set <code>META_WEBHOOK_VERIFY_TOKEN</code> and point the app's webhook at <code>{typeof window !== "undefined" ? window.location.origin : ""}/meta/webhook</code>.
      </div>}

      {config && config.configured && <>
        <label style={{ display: "block", fontSize: 11, fontWeight: 750, margin: "14px 0 6px" }}>Connect the number to this bot</label>
        <select value={botId} onChange={(e) => setBotId(e.target.value)}
          style={{ width: "100%", boxSizing: "border-box", border: "1px solid #dce5df", borderRadius: 9, padding: "10px 12px", font: "12px/1.5 inherit", background: "#fff" }}>
          {!savedFlows.length && <option value="">No saved bots yet — create one first</option>}
          {savedFlows.map((f) => <option key={f.id} value={f.id}>{f.name}{f.active ? " · live" : ""}</option>)}
        </select>

        <button onClick={launch} disabled={busy || !sdkReady || !botId}
          style={{ marginTop: 14, border: 0, borderRadius: 10, padding: "12px 18px", background: "#1877f2", color: "#fff", font: "800 13px inherit", cursor: busy ? "default" : "pointer", opacity: busy || !sdkReady || !botId ? 0.6 : 1 }}>
          {busy ? "Connecting…" : !sdkReady ? "Loading…" : "Connect with Facebook"}
        </button>
        <p style={{ fontSize: 10.5, color: "#87938a", lineHeight: 1.7, margin: "12px 0 0" }}>
          Meta's own window opens. Pick or create your WhatsApp Business account and number; with coexistence the
          number keeps working in the WhatsApp Business app too. When it closes, the bot goes live on that number.
        </p>
      </>}

      {error && <div role="alert" style={{ marginTop: 14, padding: 12, borderRadius: 10, background: "#fff1f0", border: "1px solid #f5d2ce", color: "#a12c24", fontSize: 11.5, lineHeight: 1.6 }}>{error}</div>}

      {result && <div style={{ marginTop: 14, padding: 14, borderRadius: 11, background: "#eef6f0", border: "1px solid #dceade", fontSize: 12, color: "#285b3c", lineHeight: 1.7 }}>
        <b>✓ Connected.</b> {result.displayNumber ? <>Number <b>{result.displayNumber}</b> is now live on <b>{result.botName}</b>.</> : <><b>{result.botName}</b> is now live on your WhatsApp number.</>} Send it a message to try it.
      </div>}
    </section>
  </div>;
}
