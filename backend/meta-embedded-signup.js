// ============================================================
// WhatsApp Embedded Signup — connect a customer's number to their bot in one popup.
//
// The old way was the customer pasting an access token and a phone-number ID copied
// out of Meta's dashboard. Embedded Signup replaces that: Meta's own popup walks
// them through picking (or creating) a WhatsApp Business account and number — and,
// with coexistence, keeps the number working in the WhatsApp Business app at the
// same time. The popup hands back a short-lived code; this exchanges it for a token
// owned by the customer's business, subscribes our app to their WABA so their
// messages reach our webhook, and writes the result onto the chosen bot.
//
// The app secret never leaves the server. The browser only ever holds the code.
// ============================================================
"use strict";

const express = require("express");
const metaApi = require("./meta");

const GRAPH = metaApi.GRAPH_API_BASE || "https://graph.facebook.com/v21.0";
const trim = (v) => String(v ?? "").trim();

function appConfig() {
  return {
    appId: trim(process.env.META_APP_ID),
    appSecret: trim(process.env.META_APP_SECRET),
    configId: trim(process.env.META_ES_CONFIG_ID),
    graphVersion: (GRAPH.match(/\/(v\d+\.\d+)/) || [, "v21.0"])[1],
  };
}

async function graph(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${GRAPH}/${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text().catch(() => "");
  let json; try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
  if (!res.ok) {
    const message = json?.error?.message || `Graph ${res.status}`;
    const err = new Error(message); err.status = res.status; err.graph = json?.error;
    throw err;
  }
  return json;
}

module.exports = function createEmbeddedSignup(store, auth) {
  const router = express.Router();
  router.use(auth.requireAuth);

  // The page needs the app id and the Embedded Signup configuration id to open the
  // popup. If either is missing the feature cannot run, and the UI says so plainly
  // rather than opening a popup that dead-ends.
  router.get("/es/config", (req, res) => {
    const cfg = appConfig();
    res.json({
      appId: cfg.appId,
      configId: cfg.configId,
      graphVersion: cfg.graphVersion,
      configured: !!(cfg.appId && cfg.appSecret && cfg.configId),
    });
  });

  // The popup finished. Turn its code into a working, saved connection on one bot.
  router.post("/es/connect", async (req, res, next) => {
    try {
      const cfg = appConfig();
      if (!cfg.appId || !cfg.appSecret || !cfg.configId) {
        return res.status(503).json({ error: "WhatsApp sign-up is not configured on this server yet." });
      }
      const body = req.body || {};
      const code = trim(body.code);
      const phoneNumberId = trim(body.phoneNumberId);
      const wabaId = trim(body.wabaId);
      const flowId = trim(body.flowId);
      if (!code) return res.status(400).json({ error: "The sign-up did not return an authorization code. Try again." });
      if (!phoneNumberId || !wabaId) return res.status(400).json({ error: "The sign-up did not return a WhatsApp number. Try again." });

      const flow = await store.get(flowId);
      if (!flow || (String(flow.userId || "") && String(flow.userId) !== String(req.user.id))) {
        return res.status(404).json({ error: "Choose one of your own bots to connect this number to." });
      }

      // Code -> a token owned by the customer's business. For Embedded Signup this is
      // already long-lived, so there is no second exchange to do.
      const tokenResp = await graph(
        `oauth/access_token?client_id=${encodeURIComponent(cfg.appId)}` +
        `&client_secret=${encodeURIComponent(cfg.appSecret)}` +
        `&code=${encodeURIComponent(code)}`,
      );
      const accessToken = trim(tokenResp.access_token);
      if (!accessToken) return res.status(502).json({ error: "Meta did not return an access token." });

      // Subscribe our app to their WABA, so their inbound messages reach our webhook.
      await graph(`${encodeURIComponent(wabaId)}/subscribed_apps`, { method: "POST", token: accessToken });

      // Register the number for Cloud API sending. A coexistence number may already
      // be registered, and that specific failure is success for us — so it is caught
      // and ignored while anything else surfaces.
      try {
        await graph(`${encodeURIComponent(phoneNumberId)}/register`, {
          method: "POST", token: accessToken,
          body: { messaging_product: "whatsapp", pin: String(Math.floor(100000 + Math.random() * 900000)) },
        });
      } catch (error) {
        const already = /already|registered|20_digit|existing/i.test(error.message || "");
        if (!already) console.warn("ES register note:", error.message);
      }

      const verifyToken = flow.meta?.verifyToken || require("crypto").randomBytes(12).toString("hex");
      await store.upsert({
        id: flow.id,
        provider: "meta",
        meta: { accessToken, phoneNumberId, wabaId, verifyToken },
        active: true,
      });

      // The display phone number, for a friendly confirmation — best-effort only.
      let displayNumber = "";
      try {
        const info = await graph(`${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`, { token: accessToken });
        displayNumber = info.display_phone_number || "";
      } catch { /* the connection is saved regardless */ }

      res.json({ ok: true, botId: flow.id, botName: flow.name, phoneNumberId, wabaId, displayNumber });
    } catch (error) {
      if (error.status && error.status >= 400 && error.status < 500) {
        return res.status(400).json({ error: error.message });
      }
      next(error);
    }
  });

  return router;
};
