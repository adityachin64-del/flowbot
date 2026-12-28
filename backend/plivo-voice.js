// ============================================================
// Plivo voice, for dialling a calling list from a laptop.
//
// A tel: link hands the number to whatever the machine has installed, which on a
// laptop is nobody's decision but the operating system's. This places the call from
// the browser itself over WebRTC: one PSTN leg, billed at Plivo's browser rate, and
// — the part a tel: link can never give — a callback that says whether the person
// actually picked up, so the missed-call follow-up needs no tap at all.
//
// The account credentials never reach the browser. Plivo mints a short-lived JWT
// from them here, and that is what the page logs in with.
// ============================================================
"use strict";

const crypto = require("crypto");

const PLIVO_API_BASE = process.env.PLIVO_API_BASE || "https://api.plivo.com";

const digitsOf = (value) => String(value ?? "").replace(/\D/g, "");

/** Escape text for an XML attribute or text node. */
const xmlEscape = (value) => String(value ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/**
 * Ask Plivo for a browser access token.
 *
 * Plivo signs these itself, so the auth token stays on this side and the page only
 * ever holds a JWT that expires. Validity is capped at 24 hours by Plivo; a few
 * minutes is all a dial needs, and the page asks again when it needs another.
 */
async function mintAccessToken(creds, { ttlSeconds = 3600 } = {}) {
  const authId = String(creds.authId || "").trim();
  const authToken = String(creds.authToken || "").trim();
  const endpoint = String(creds.endpoint || "").trim();
  if (!authId || !authToken) throw new Error("Plivo Auth ID and Auth Token are both required.");
  if (!endpoint) throw new Error("Plivo endpoint username is required.");

  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: authId,
    sub: endpoint,
    nbf: now - 30,                                        // a little slack for clock drift
    exp: now + Math.max(60, Math.min(86400, ttlSeconds)),
    per: { voice: { incoming_allow: false, outgoing_allow: true } },
  };
  if (creds.appId) claims.app = String(creds.appId).trim();

  const response = await fetch(`${PLIVO_API_BASE}/v1/Account/${encodeURIComponent(authId)}/JWT/Token/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Basic " + Buffer.from(`${authId}:${authToken}`).toString("base64"),
    },
    body: JSON.stringify(claims),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Plivo token ${response.status}: ${detail.slice(0, 300)}`);
  }
  const data = await response.json();
  if (!data.token) throw new Error("Plivo returned no access token.");
  return { token: data.token, expiresAt: new Date(claims.exp * 1000).toISOString() };
}

/**
 * The Answer URL's reply: bridge the browser leg to the lead's number.
 *
 * `action` is where the outcome lands once the dial finishes. `timeout` is how long
 * the lead's phone rings before Plivo gives up and reports no-answer — which is the
 * whole point, so it is the one number worth tuning.
 */
function dialXml({ to, callerId, actionUrl, timeout = 30 }) {
  const number = digitsOf(to);
  if (!number) throw new Error("No number to dial.");
  const ring = Math.max(10, Math.min(120, Number(timeout) || 30));
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial callerId="${xmlEscape(digitsOf(callerId))}" action="${xmlEscape(actionUrl)}" method="POST" timeout="${ring}" redirect="false">
    <Number>${xmlEscape(number)}</Number>
  </Dial>
</Response>`;
}

/**
 * Read Plivo's verdict on the dial.
 *
 * Only a completed call with time on the clock counts as picked up. Everything else
 * — rang out, busy, rejected, failed — is someone who did not take the call, which
 * is exactly who the follow-up message is for. A zero-second "completed" is the
 * caller hanging up before the lead answered, so it is not an answer either.
 */
function outcomeFromDial({ dialStatus, duration }) {
  const seconds = Math.max(0, Math.round(Number(duration) || 0));
  const status = String(dialStatus || "").toLowerCase();
  if (status === "completed" && seconds > 0) return { outcome: "answered", seconds };
  return { outcome: "no_answer", seconds };
}

/**
 * Plivo signs every callback it sends. Verifying it matters here because these URLs
 * are public and acting on one sends a WhatsApp message to a customer.
 *
 * V3: base = url + "." + nonce, signed HMAC-SHA256 with the auth token, base64.
 * The header may carry several comma-separated signatures; any match is good.
 */
function verifySignature({ url, nonce, signature, authToken }) {
  if (!url || !nonce || !signature || !authToken) return false;
  const expected = crypto.createHmac("sha256", String(authToken))
    .update(`${url}.${nonce}`).digest("base64");
  const expectedBuffer = Buffer.from(expected);
  return String(signature).split(",").some((candidate) => {
    const supplied = Buffer.from(candidate.trim());
    return supplied.length === expectedBuffer.length && crypto.timingSafeEqual(supplied, expectedBuffer);
  });
}

module.exports = { mintAccessToken, dialXml, outcomeFromDial, verifySignature, xmlEscape, PLIVO_API_BASE };
