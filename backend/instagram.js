// ============================================================
// Instagram messaging adapter (Instagram Graph API, same Meta app as WhatsApp).
// - extractIncoming(): pull {from, text} out of an "instagram" webhook payload
// - sendText(): reply via Graph API POST /<IG_ACCOUNT_ID>/messages
// - extractInstagramId(): the business IG account id a message arrived on, so the
//   shared /meta/webhook can route it to the right bot (store.getByInstagramId).
//
// Instagram shares the Meta app's single webhook callback with WhatsApp; the two are
// told apart by the top-level `object` ("instagram" vs "whatsapp_business_account").
// Creds stored per bot: { accessToken, igId, username? }. GRAPH_API_BASE is shared.
// ============================================================
const { readableMenuFallback } = require("./meta");

const GRAPH_API_BASE = process.env.GRAPH_API_BASE || "https://graph.facebook.com/v23.0";

/** The IG business-account id a webhook arrived on (entry[].id), used for routing. */
function extractInstagramId(body) {
  for (const entry of body?.entry || []) {
    if (entry && entry.id) return String(entry.id);
  }
  return null;
}

/**
 * Extract the first genuinely-inbound DM from an Instagram webhook.
 * Instagram uses the Messenger-style shape: entry[].messaging[] with sender.id and
 * message.text. Echoes (our own outbound) carry is_echo and must be skipped so the
 * bot never replies to itself; reactions/reads/deletes carry no message.text.
 */
function extractIncoming(body) {
  const event = body?.entry?.[0]?.messaging?.[0];
  if (!event) return null;
  const msg = event.message;
  if (!msg || msg.is_echo) return null; // our own sent message echoed back
  const from = event.sender && event.sender.id;
  if (!from) return null;
  // Text, or a tapped quick-reply payload. Attachments (images/audio) are not yet
  // handled here, so ignore messages that carry neither.
  const text = msg.text ?? msg.quick_reply?.payload ?? "";
  if (!text) return null;
  return { from: String(from), text: String(text), id: msg.mid, type: "text" };
}

/** Send a DM reply. Instagram has no WhatsApp-style buttons, so a menu marker is
 *  rendered as the same plain numbered-list text the buttonless providers use. */
async function sendText(creds, to, text) {
  const url = `${GRAPH_API_BASE}/${creds.igId}/messages`;
  const payload = { recipient: { id: String(to) }, message: { text: readableMenuFallback(text) } };
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Instagram API ${res.status}: ${detail.slice(0, 300)}`);
  }
  return res.json().catch(() => ({}));
}

module.exports = { extractIncoming, sendText, extractInstagramId, GRAPH_API_BASE };
