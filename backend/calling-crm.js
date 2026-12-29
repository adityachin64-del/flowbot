// ============================================================
// Calling CRM — a dialling list that closes its own loop.
//
// A row here is a phone number somebody has to ring. The browser dials it with a
// tel: link, so the call is placed by whatever dialler the machine already has;
// no softphone, no voice provider, no credentials. What the browser cannot see is
// whether the call was picked up — there is no web API that reports it — so the
// outcome comes from one tap, and a call left unmarked resolves itself after the
// owner's configured wait. Either way, "no answer" is the trigger: the number gets
// a WhatsApp message saying the call was attempted, sent from one of the owner's
// own bots, so the reply lands in the same Inbox thread as any other conversation.
// ============================================================
"use strict";

const express = require("express");
const crypto = require("crypto");
const metaApi = require("./meta");
const plivo = require("./plivo-voice");
const employeeTypes = require("./ai-employee-types");
const { readSheet } = require("./sheet-read");

const MAX_IMPORT_ROWS = 20000;
const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
const PAGE_SIZE = 100;

const DEFAULT_TEMPLATE =
  "Hi {{name}}, this is {{bot}}. We just tried calling you on {{phone}} but could not reach you. " +
  "Reply here with a good time and we will call back — or just tell us what you need and we can help over WhatsApp.";

// A contact's lifecycle. 'new' has never been dialled; the rest are outcomes the
// owner can also set by hand from the table.
const CONTACT_STATUSES = ["new", "answered", "no_answer", "callback", "not_interested", "wrong_number", "won"];
// A finished lead: a scheduled callback on one of these is not "due", it is history.
const CLOSED_STATUSES = ["won", "not_interested", "wrong_number"];
const CALL_OUTCOMES = ["answered", "no_answer", "cancelled"];
// How the call is placed. "browser" hands the number to the machine's own dialler
// with a tel: link — free, and on a phone that is a real cellular call. "plivo"
// places it from the page over WebRTC, which costs per minute but reports back
// whether the lead actually picked up.
const DIALERS = ["browser", "plivo"];
// What an unanswered call does: send the one fixed sentence, or drop the lead
// into the bot's flow at its Missed Call block and let the flow do the talking.
const FOLLOW_UP_MODES = ["message", "flow"];

const id = () => crypto.randomUUID();
const norm = (value, max = 300) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const digitsOf = (value) => String(value ?? "").replace(/\D/g, "");

/**
 * Phone text as typed anywhere (Excel cell, form field) -> bare international digits.
 * A number with no country code is read as local and takes the owner's default.
 */
function normalizePhone(raw, defaultCode = "+91") {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const code = digitsOf(defaultCode) || "91";
  // 00-prefixed international dialling is the same thing as "+".
  const international = /^(\+|00)/.test(text);
  let digits = digitsOf(text);
  if (!digits) return "";
  if (international) digits = digits.replace(/^0+/, "");
  else {
    digits = digits.replace(/^0+/, "");  // trunk zero
    // Whether the code is already there is a question of length, not of prefix: an Indian
    // mobile may itself begin "91", and testing the prefix alone left those ten digits
    // short of a dialable number.
    const alreadyInternational = digits.startsWith(code) && digits.length >= code.length + 9;
    if (!alreadyInternational && digits.length <= 11) digits = code + digits;
  }
  return digits.length >= 8 && digits.length <= 15 ? digits : "";
}

/** Each provider's sendText expects the recipient in its own shape. */
function recipientFor(provider, digits) {
  if (provider === "green") return `${digits}@c.us`;
  if (provider === "twilio" || provider === "wasender") return `+${digits}`;
  return digits; // meta, whapi and whinta all take bare international digits
}

function renderTemplate(template, contact, botName) {
  const values = {
    name: norm(contact.name) || "there",
    phone: "+" + digitsOf(contact.phone),
    company: norm(contact.company),
    city: norm(contact.city),
    bot: norm(botName) || "our team",
  };
  return String(template || DEFAULT_TEMPLATE)
    .replace(/\{\{\s*(name|phone|company|city|bot)\s*\}\}/gi, (_, key) => values[key.toLowerCase()])
    .replace(/[ \t]{2,}/g, " ")
    .trim()
    .slice(0, 1500);
}

/* ---------------------- spreadsheet column mapping ---------------------- */

const HEADER_PATTERNS = [
  ["phone", /^(phone|mobile|mob|cell|contact|contact ?(no|number)|phone ?(no|number)|mobile ?(no|number)|whatsapp|number|tel|telephone)$/i],
  ["name", /^(name|full ?name|contact ?name|customer|customer ?name|person|client|lead|first ?name|owner)$/i],
  ["company", /^(company|company ?name|business|business ?name|organisation|organization|firm|shop|store|account)$/i],
  ["email", /^(e-?mail|email ?(id|address)?|mail)$/i],
  ["city", /^(city|town|location|place|area|district|region|state)$/i],
  ["notes", /^(notes?|remarks?|comments?|description|details|requirement|message)$/i],
];

const looksLikePhone = (value) => {
  const digits = digitsOf(value);
  return digits.length >= 8 && digits.length <= 15 && /^[\d\s()+\-.]+$/.test(String(value).trim());
};

/**
 * Work out which column holds what.
 *
 * A labelled header row is matched by name. A sheet exported without headers — or with
 * labels nobody recognises — still has one column that is mostly phone numbers, so that
 * column is found by looking at the data, and the first mostly-text column becomes the name.
 */
function mapColumns(rows) {
  const width = Math.max(...rows.map((row) => row.length), 0);
  const header = rows[0] || [];
  const mapping = {};
  let labelled = 0;
  for (let column = 0; column < width; column++) {
    const label = norm(header[column], 60);
    const hit = HEADER_PATTERNS.find(([, pattern]) => pattern.test(label));
    if (hit && mapping[hit[0]] === undefined) { mapping[hit[0]] = column; labelled++; }
  }
  const hasHeader = labelled > 0 && mapping.phone !== undefined;
  if (hasHeader) return { mapping, firstDataRow: 1 };

  // No usable header: score every column over the first rows and pick by content.
  const sample = rows.slice(0, 50);
  const scores = [];
  for (let column = 0; column < width; column++) {
    const cells = sample.map((row) => String(row[column] ?? "").trim()).filter(Boolean);
    scores.push({
      column,
      phones: cells.filter(looksLikePhone).length,
      words: cells.filter((cell) => /[A-Za-zऀ-ॿ]{2,}/.test(cell) && !looksLikePhone(cell)).length,
      filled: cells.length,
    });
  }
  const phoneColumn = scores.filter((s) => s.filled && s.phones / s.filled > 0.6).sort((a, b) => b.phones - a.phones)[0];
  if (!phoneColumn) return { mapping: {}, firstDataRow: 0 };
  const nameColumn = scores.filter((s) => s.column !== phoneColumn.column && s.words > 0).sort((a, b) => b.words - a.words)[0];
  const out = { phone: phoneColumn.column };
  if (nameColumn) out.name = nameColumn.column;
  // A header row that was not recognised still should not become a contact.
  const headerIsData = looksLikePhone(header[phoneColumn.column]);
  return { mapping: out, firstDataRow: headerIsData ? 0 : 1 };
}

/* ------------------------------- module -------------------------------- */

module.exports = function createCallingCrm(store, auth, { sendToCustomer, runMissedCallFlow }) {
  const router = express.Router();

  let schemaReady = null;
  function ready() {
    if (!schemaReady) schemaReady = ensureTables().catch((error) => { schemaReady = null; throw error; });
    return schemaReady;
  }

  async function ensureTables() {
    await store.ready();
    await store.pool.query(`
      CREATE TABLE IF NOT EXISTS calling_crm_contacts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL,
        company TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        city TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'new',
        attempts INTEGER NOT NULL DEFAULT 0,
        last_called_at TIMESTAMPTZ,
        last_outcome TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'manual',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE(user_id, phone)
      );
      CREATE INDEX IF NOT EXISTS calling_crm_contacts_user_idx ON calling_crm_contacts(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS calling_crm_contacts_status_idx ON calling_crm_contacts(user_id, status);

      CREATE TABLE IF NOT EXISTS calling_crm_calls (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        contact_id TEXT NOT NULL REFERENCES calling_crm_contacts(id) ON DELETE CASCADE,
        phone TEXT NOT NULL,
        outcome TEXT NOT NULL DEFAULT 'pending',
        resolved_by TEXT NOT NULL DEFAULT '',
        duration_seconds INTEGER NOT NULL DEFAULT 0,
        follow_up_status TEXT NOT NULL DEFAULT 'none',
        follow_up_error TEXT NOT NULL DEFAULT '',
        follow_up_text TEXT NOT NULL DEFAULT '',
        follow_up_bot_id TEXT,
        dialed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        resolved_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS calling_crm_calls_contact_idx ON calling_crm_calls(contact_id, dialed_at DESC);
      -- The sweep below reads exactly this: every call still waiting on an outcome.
      CREATE INDEX IF NOT EXISTS calling_crm_calls_pending_idx ON calling_crm_calls(dialed_at) WHERE outcome = 'pending';

      CREATE TABLE IF NOT EXISTS calling_crm_settings (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        bot_id TEXT REFERENCES flows(id) ON DELETE SET NULL,
        message_template TEXT NOT NULL DEFAULT '',
        auto_no_answer_minutes INTEGER NOT NULL DEFAULT 3,
        follow_up_enabled BOOLEAN NOT NULL DEFAULT true,
        default_country_code TEXT NOT NULL DEFAULT '+91',
        meta_template_name TEXT NOT NULL DEFAULT '',
        meta_template_language TEXT NOT NULL DEFAULT 'en',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    // Added after the first release, so an installed copy grows into them.
    await store.pool.query(`
      ALTER TABLE calling_crm_settings ADD COLUMN IF NOT EXISTS dialer TEXT NOT NULL DEFAULT 'browser';
      ALTER TABLE calling_crm_settings ADD COLUMN IF NOT EXISTS plivo_auth_id TEXT NOT NULL DEFAULT '';
      ALTER TABLE calling_crm_settings ADD COLUMN IF NOT EXISTS plivo_auth_token TEXT NOT NULL DEFAULT '';
      ALTER TABLE calling_crm_settings ADD COLUMN IF NOT EXISTS plivo_app_id TEXT NOT NULL DEFAULT '';
      ALTER TABLE calling_crm_settings ADD COLUMN IF NOT EXISTS plivo_endpoint TEXT NOT NULL DEFAULT '';
      ALTER TABLE calling_crm_settings ADD COLUMN IF NOT EXISTS plivo_caller_id TEXT NOT NULL DEFAULT '';
      ALTER TABLE calling_crm_settings ADD COLUMN IF NOT EXISTS ring_seconds INTEGER NOT NULL DEFAULT 30;
      -- Which dialler placed the attempt, and the unguessable token the provider's
      -- public callbacks name it by.
      ALTER TABLE calling_crm_calls ADD COLUMN IF NOT EXISTS dialer TEXT NOT NULL DEFAULT 'browser';
      ALTER TABLE calling_crm_calls ADD COLUMN IF NOT EXISTS public_token TEXT;
      ALTER TABLE calling_crm_calls ADD COLUMN IF NOT EXISTS provider_status TEXT NOT NULL DEFAULT '';
      -- How long the agent was out of the browser while the handset had the call.
      ALTER TABLE calling_crm_calls ADD COLUMN IF NOT EXISTS away_seconds INTEGER;
      ALTER TABLE calling_crm_settings ADD COLUMN IF NOT EXISTS detect_by_return BOOLEAN NOT NULL DEFAULT true;
      ALTER TABLE calling_crm_settings ADD COLUMN IF NOT EXISTS no_answer_under_seconds INTEGER NOT NULL DEFAULT 20;
      ALTER TABLE calling_crm_settings ADD COLUMN IF NOT EXISTS answered_over_seconds INTEGER NOT NULL DEFAULT 45;
      -- 'message' sends the one sentence below; 'flow' hands the lead to the bot's
      -- own flow at its Missed Call block, where anything can follow.
      ALTER TABLE calling_crm_settings ADD COLUMN IF NOT EXISTS follow_up_mode TEXT NOT NULL DEFAULT 'message';

      -- When to ring this person back. A telecaller's whole day is "who do I call
      -- next, and when" — so the callback time is a column, not a line in the notes.
      ALTER TABLE calling_crm_contacts ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS calling_crm_contacts_scheduled_idx
        ON calling_crm_contacts(user_id, scheduled_at) WHERE scheduled_at IS NOT NULL;

      -- Pairing a phone to a workspace.
      --
      -- The alternative was the agent typing the owner's email and password into
      -- a handset, which hands every caller the keys to the whole workspace. A
      -- code is short-lived, single-use, and says nothing about who owns it.
      CREATE TABLE IF NOT EXISTS calling_crm_pairings (
        code TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        label TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at TIMESTAMPTZ NOT NULL,
        claimed_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS calling_crm_pairings_user_idx ON calling_crm_pairings(user_id, created_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS calling_crm_calls_token_idx ON calling_crm_calls(public_token) WHERE public_token IS NOT NULL;
    `);
  }

  /* ------------------------------ settings ------------------------------ */

  async function loadSettings(userId) {
    const { rows } = await store.pool.query("SELECT * FROM calling_crm_settings WHERE user_id=$1", [userId]);
    const row = rows[0] || {};
    return {
      botId: row.bot_id || "",
      messageTemplate: row.message_template || DEFAULT_TEMPLATE,
      autoNoAnswerMinutes: Number.isFinite(Number(row.auto_no_answer_minutes)) ? Number(row.auto_no_answer_minutes) : 3,
      followUpEnabled: row.follow_up_enabled !== false,
      defaultCountryCode: row.default_country_code || "+91",
      metaTemplateName: row.meta_template_name || "",
      metaTemplateLanguage: row.meta_template_language || "en",
      dialer: DIALERS.includes(row.dialer) ? row.dialer : "browser",
      // Reading the outcome off how long the handset kept the agent away.
      followUpMode: FOLLOW_UP_MODES.includes(row.follow_up_mode) ? row.follow_up_mode : "message",
      detectByReturn: row.detect_by_return !== false,
      noAnswerUnderSeconds: Number(row.no_answer_under_seconds) || 20,
      answeredOverSeconds: Number(row.answered_over_seconds) || 45,
      ringSeconds: Number(row.ring_seconds) || 30,
      plivoAuthId: row.plivo_auth_id || "",
      plivoAppId: row.plivo_app_id || "",
      plivoEndpoint: row.plivo_endpoint || "",
      plivoCallerId: row.plivo_caller_id || "",
      // The auth token is a secret: the page is told whether one is saved, never what it is.
      plivoAuthTokenSet: !!row.plivo_auth_token,
    };
  }

  /** The same row, with the secret, for server-side use only. */
  async function plivoCredentials(userId) {
    const { rows } = await store.pool.query(
      "SELECT plivo_auth_id, plivo_auth_token, plivo_app_id, plivo_endpoint, plivo_caller_id FROM calling_crm_settings WHERE user_id=$1",
      [userId]
    );
    const row = rows[0] || {};
    return {
      authId: row.plivo_auth_id || "",
      authToken: row.plivo_auth_token || "",
      appId: row.plivo_app_id || "",
      endpoint: row.plivo_endpoint || "",
      callerId: row.plivo_caller_id || "",
    };
  }

  async function sendableBots(userId) {
    const { rows } = await store.pool.query(
      `SELECT id, name, provider, active,
              -- Attaching the CRM to a flow only means anything if the flow has a
              -- door for the call to come in through, so the page is told up front.
              -- Two doors count: the Missed Call block, and an AI Employee, which
              -- handles an unanswered call without needing a block at all.
              EXISTS (
                SELECT 1 FROM jsonb_array_elements(nodes) AS node
                 WHERE node->>'type' = 'missed_call'
              ) AS has_missed_call_block,
              EXISTS (
                SELECT 1 FROM jsonb_array_elements(nodes) AS node
                 WHERE node->>'type' = ANY($2)
              ) AS has_ai_employee
         FROM flows
        WHERE (user_id=$1 OR user_id IS NULL) AND provider <> 'widget'
        ORDER BY active DESC, updated_at DESC LIMIT 50`,
      [userId, employeeTypes.AI_EMPLOYEE_TYPES]
    );
    return rows.map((row) => ({
      id: row.id, name: row.name, provider: row.provider, active: !!row.active,
      hasMissedCallBlock: !!row.has_missed_call_block,
      hasAiEmployee: !!row.has_ai_employee,
      canRunMissedCall: !!row.has_missed_call_block || !!row.has_ai_employee,
    }));
  }

  /* ---------------------------- the follow-up ---------------------------- */

  /**
   * Send the "we tried to reach you" message for one unanswered call.
   * Never throws: the outcome is recorded on the call row either way, because a
   * provider refusing the message must not undo the agent's tap.
   */
  async function sendFollowUp(call, contact, settings, durationSeconds = 0) {
    if (!settings.followUpEnabled) return { status: "skipped", error: "Follow-up messages are switched off." };
    if (!settings.botId) return { status: "failed", error: "No WhatsApp bot is selected to send follow-ups from." };

    const flow = await store.get(settings.botId).catch(() => null);
    if (!flow) return { status: "failed", error: "The selected bot no longer exists." };
    if (String(flow.userId || "") && String(flow.userId) !== String(call.user_id)) {
      return { status: "failed", error: "The selected bot belongs to another account." };
    }
    if (!flow.active) return { status: "failed", error: `Activate "${flow.name}" on a WhatsApp provider before follow-ups can be sent.` };

    const text = renderTemplate(settings.messageTemplate, contact, flow.name);
    const to = recipientFor(flow.provider, digitsOf(contact.phone));

    // Hand the lead to the bot's own flow instead of sending the one sentence. The
    // flow decides what to say — and if an AI Employee sits after the Missed Call
    // block, it opens the conversation itself and can take it as far as a booking.
    if (settings.followUpMode === "flow") {
      if (!runMissedCallFlow) return { status: "failed", error: "Flow follow-ups are not available on this server." };
      try {
        const run = await runMissedCallFlow(flow, to, {
          // {bot} is one of the placeholders the fixed-message template offers, so
          // the flow has to know it too — an owner should not meet two vocabularies.
          // An unseeded {var} makes the engine stop and ask the lead for it, which
          // is how the ready-made template greeted its first lead with
          // "please share your bot".
          bot: String(flow.name || "").trim(),
          name: norm(contact.name),
          phone: "+" + digitsOf(contact.phone),
          company: norm(contact.company),
          city: norm(contact.city),
          email: norm(contact.email),
          callAttempts: Number(contact.attempts || 0),
          // The call row is still unwritten at this point — resolveCall updates it
          // after the follow-up, so the length has to be handed in.
          callSeconds: Math.max(0, Math.round(Number(durationSeconds) || 0)),
        });
        if (!run.delivered) {
          return { status: "failed", error: "The flow reached its Missed Call block but produced no message. Add a Text, Menu or AI block after it.", botId: flow.id };
        }
        return { status: "sent", error: "", text: run.text, botId: flow.id };
      } catch (error) {
        return { status: "failed", error: String(error?.message || error).slice(0, 400), botId: flow.id };
      }
    }

    try {
      if (flow.provider === "meta" && settings.metaTemplateName) {
        // Outside the 24-hour window only an approved template is delivered, and the
        // message body then lives in Meta's template — the text we render fills {{1}}.
        await metaApi.sendTemplate(flow.meta, to, {
          name: settings.metaTemplateName,
          language: settings.metaTemplateLanguage,
          bodyParams: [norm(contact.name) || "there"],
        });
      } else {
        await sendToCustomer(flow, flow.provider, to, text);
      }
      // Logged like a broadcast, so the thread exists in the Inbox and the lead's
      // reply arrives as an ordinary inbound message on the bot.
      store.logChatMessages(flow.id, `${flow.id}|${to}`, flow.provider, [["agent", text]]).catch(() => {});
      return { status: "sent", error: "", text, botId: flow.id };
    } catch (error) {
      const detail = String(error?.message || error);
      // 131047 is the Cloud API's own words for "the 24-hour window has closed".
      const hint = /131047|24 hours|re-?engagement/i.test(detail) && !settings.metaTemplateName
        ? " This number has not messaged your bot, so WhatsApp needs an approved template — add one in Follow-up settings."
        : "";
      return { status: "failed", error: (detail + hint).slice(0, 400), text, botId: flow.id };
    }
  }

  /** Record an outcome on a call and carry it onto its contact. */
  async function resolveCall(call, outcome, resolvedBy, durationSeconds, awaySeconds = null) {
    const contactStatus = { answered: "answered", no_answer: "no_answer", cancelled: null }[outcome];
    let followUp = { status: "none", error: "", text: "", botId: null };

    if (outcome === "no_answer") {
      const { rows } = await store.pool.query("SELECT * FROM calling_crm_contacts WHERE id=$1", [call.contact_id]);
      const contact = rows[0];
      if (contact) followUp = await sendFollowUp(call, contact, await loadSettings(call.user_id), durationSeconds);
    }

    await store.pool.query(
      `UPDATE calling_crm_calls
          SET outcome=$2, resolved_by=$3, resolved_at=now(), duration_seconds=$4,
              follow_up_status=$5, follow_up_error=$6, follow_up_text=$7, follow_up_bot_id=$8,
              away_seconds=COALESCE($9, away_seconds)
        WHERE id=$1`,
      [call.id, outcome, resolvedBy, Math.max(0, Math.min(86400, Math.round(Number(durationSeconds) || 0))),
       followUp.status, followUp.error || "", followUp.text || "", followUp.botId || null,
       awaySeconds == null ? null : Math.max(0, Math.min(86400, Math.round(Number(awaySeconds) || 0)))]
    );
    if (contactStatus) {
      await store.pool.query(
        "UPDATE calling_crm_contacts SET status=$2, last_outcome=$2, updated_at=now() WHERE id=$1",
        [call.contact_id, contactStatus]
      );
    } else {
      // A mis-dial is taken back: the attempt it added is undone.
      await store.pool.query(
        `UPDATE calling_crm_contacts SET attempts=GREATEST(0, attempts-1), updated_at=now() WHERE id=$1`,
        [call.contact_id]
      );
    }
    return followUp;
  }

  /**
   * Resolve calls nobody marked. The agent who dials twenty numbers in a row is not
   * going to tap an outcome on each one, and a lead who was never reached should still
   * get the message — so after the owner's wait, silence is read as "no answer".
   *
   * Runs from the broadcast cron and, on a persistent host, from its timer; it is also
   * nudged when the table is read, so a local install with no scheduler still behaves.
   */
  let sweeping = false;
  async function sweepPendingCalls(limit = 50) {
    if (sweeping) return { callingCrmResolved: 0 };
    sweeping = true;
    let resolved = 0;
    try {
      await ready();
      // Claim first: a second sweep must not send the same message twice.
      const { rows } = await store.pool.query(
        `UPDATE calling_crm_calls SET outcome='sweeping'
           WHERE id IN (
             SELECT c.id FROM calling_crm_calls c
             LEFT JOIN calling_crm_settings s ON s.user_id = c.user_id
             WHERE c.outcome='pending'
               AND COALESCE(s.auto_no_answer_minutes, 3) > 0
               AND c.dialed_at < now() - make_interval(mins => COALESCE(s.auto_no_answer_minutes, 3))
             ORDER BY c.dialed_at
             LIMIT $1
             FOR UPDATE OF c SKIP LOCKED
           )
         RETURNING *`,
        [Math.max(1, Math.min(200, limit))]
      );
      for (const call of rows) {
        const seconds = Math.round((Date.now() - new Date(call.dialed_at).getTime()) / 1000);
        try {
          await resolveCall(call, "no_answer", "auto", seconds);
          resolved++;
        } catch (error) {
          console.error("calling-crm sweep failed for call", call.id, error.message);
          await store.pool.query("UPDATE calling_crm_calls SET outcome='pending' WHERE id=$1", [call.id]).catch(() => {});
        }
      }
    } catch (error) {
      console.error("calling-crm sweep failed:", error.message);
    } finally {
      sweeping = false;
    }
    return { callingCrmResolved: resolved };
  }

  /* ------------------------------- routes -------------------------------- */

  const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);

  // ---------------------------------------------------------------------
  // Provider callbacks. Plivo calls these, not the owner's browser, so they sit
  // above the auth gate and are guarded instead by an unguessable per-call token
  // and the provider's own request signature. Acting on one of these sends a
  // WhatsApp message to a customer, which is why both guards are here.
  // ---------------------------------------------------------------------
  async function callByToken(token) {
    const { rows } = await store.pool.query(
      "SELECT * FROM calling_crm_calls WHERE public_token=$1", [String(token || "")]);
    return rows[0] || null;
  }

  const publicUrlOf = (req) => {
    const base = String(process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
    if (base) return base + req.originalUrl;
    const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
    return `${proto}://${req.get("host")}${req.originalUrl}`;
  };

  async function signedByPlivo(req, call) {
    const creds = await plivoCredentials(call.user_id);
    if (!creds.authToken) return false;
    return plivo.verifySignature({
      url: publicUrlOf(req),
      nonce: req.get("x-plivo-signature-v3-nonce"),
      signature: req.get("x-plivo-signature-v3"),
      authToken: creds.authToken,
    });
  }

  // Plivo asks this what to do with the leg the browser just opened; the answer is
  // "ring the lead, and tell me how it went".
  //
  // One fixed URL, because a Plivo Application carries a single Answer URL for every
  // call it places. Which attempt this is arrives instead as a custom SIP header the
  // page set when it dialled — Plivo forwards anything prefixed X-PH- to here.
  router.post("/voice/answer", wrap(async (req, res) => {
    await ready();
    const hangup = (code) => res.status(code).type("text/xml").send("<Response><Hangup/></Response>");
    const body = req.body || {};
    const token = body["X-PH-Token"] || body["X-PH-token"] || body.XPHToken || req.query.token;
    const call = await callByToken(token);
    if (!call) return hangup(404);
    if (!(await signedByPlivo(req, call))) {
      console.error("calling-crm: rejected an unsigned Plivo answer callback");
      return hangup(403);
    }
    const creds = await plivoCredentials(call.user_id);
    const settings = await loadSettings(call.user_id);
    // The action URL is mine to build, so the token rides in its path and the status
    // callback needs no header to know which attempt it is closing.
    const base = String(process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, "")
      || `${String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim()}://${req.get("host")}`;
    res.type("text/xml").send(plivo.dialXml({
      to: call.phone,
      callerId: creds.callerId,
      actionUrl: `${base}/api/calling-crm/voice/status/${encodeURIComponent(call.public_token)}`,
      timeout: settings.ringSeconds,
    }));
  }));

  // And this is the verdict: the one thing a tel: link can never report.
  router.post("/voice/status/:token", wrap(async (req, res) => {
    await ready();
    const call = await callByToken(req.params.token);
    if (!call) return res.status(404).json({ error: "unknown call" });
    if (!(await signedByPlivo(req, call))) {
      console.error("calling-crm: rejected an unsigned Plivo status callback");
      return res.status(403).json({ error: "bad signature" });
    }
    const body = req.body || {};
    const { outcome, seconds } = plivo.outcomeFromDial({
      dialStatus: body.DialStatus, duration: body.DialBLegDuration,
    });
    await store.pool.query(
      "UPDATE calling_crm_calls SET provider_status=$2 WHERE id=$1",
      [call.id, String(body.DialStatus || "").slice(0, 40)]);
    // Claim it the same way the agent's tap and the sweep do, so whichever of the
    // three arrives first is the only one that sends a message.
    const claimed = await store.pool.query(
      "UPDATE calling_crm_calls SET outcome='resolving' WHERE id=$1 AND outcome='pending' RETURNING *",
      [call.id]);
    if (!claimed.rowCount) return res.json({ ok: true, alreadyResolved: true });
    try {
      await resolveCall(claimed.rows[0], outcome, "provider", seconds);
    } catch (error) {
      await store.pool.query("UPDATE calling_crm_calls SET outcome='pending' WHERE id=$1", [call.id]).catch(() => {});
      throw error;
    }
    res.json({ ok: true, outcome });
  }));

  // ---------------------------------------------------------------------
  // Pairing. The phone has no session yet, so this one sits above the auth gate:
  // a code *is* the credential, which is why it is short, single-use, and dies
  // in ten minutes. Guessing is the only attack, so a wrong code costs a second.
  // ---------------------------------------------------------------------
  const PAIR_WINDOW_MINUTES = 10;
  let lastBadClaim = 0;

  router.post("/pair/claim", wrap(async (req, res) => {
    await ready();
    const code = String(req.body?.code || "").replace(/\D/g, "");
    // One guess per second across the whole server: a six-digit code has a
    // million values, which at this rate is centuries, and a real phone pairing
    // never notices the delay.
    const since = Date.now() - lastBadClaim;
    if (since < 1000) await new Promise((r) => setTimeout(r, 1000 - since));
    if (code.length !== 6) {
      lastBadClaim = Date.now();
      return res.status(400).json({ error: "Enter the six-digit code shown in Calling CRM." });
    }
    const { rows } = await store.pool.query(
      `UPDATE calling_crm_pairings SET claimed_at=now()
        WHERE code=$1 AND claimed_at IS NULL AND expires_at > now()
        RETURNING user_id, label`,
      [code]
    );
    if (!rows[0]) {
      lastBadClaim = Date.now();
      return res.status(404).json({ error: "That code is wrong, already used, or expired. Generate a new one." });
    }
    const token = await auth.createSession(rows[0].user_id);
    res.json({ token, label: rows[0].label });
  }));

  router.use(auth.requireAuth);

  async function getContact(userId, contactId) {
    const { rows } = await store.pool.query(
      "SELECT * FROM calling_crm_contacts WHERE id=$1 AND user_id=$2",
      [String(contactId), userId]
    );
    return rows[0] || null;
  }

  router.get("/settings", wrap(async (req, res) => {
    await ready();
    res.json({
      settings: await loadSettings(req.user.id),
      bots: await sendableBots(req.user.id),
      defaultTemplate: DEFAULT_TEMPLATE,
    });
  }));

  router.put("/settings", wrap(async (req, res) => {
    await ready();
    const body = req.body || {};
    // A field the caller left out keeps whatever is saved. Treating absent as "reset
    // to the default" meant a partial update could quietly switch the auto-mark timer
    // off, or throw away a message the owner had written. An explicit empty string
    // still clears a field — that is the owner choosing to.
    const saved = await loadSettings(req.user.id);
    const given = (key) => body[key] !== undefined && body[key] !== null;
    const botId = given("botId") ? (norm(body.botId, 80) || null) : (saved.botId || null);
    if (botId) {
      const flow = await store.get(botId).catch(() => null);
      if (!flow || (String(flow.userId || "") && String(flow.userId) !== String(req.user.id))) {
        return res.status(400).json({ error: "Choose one of your own bots to send follow-ups from." });
      }
    }
    const template = given("messageTemplate")
      ? (String(body.messageTemplate).trim().slice(0, 1200) || DEFAULT_TEMPLATE)
      : saved.messageTemplate;
    const minutes = given("autoNoAnswerMinutes")
      ? Math.max(0, Math.min(120, Math.round(Number(body.autoNoAnswerMinutes) || 0)))
      : saved.autoNoAnswerMinutes;
    const countryCode = given("defaultCountryCode")
      ? "+" + (digitsOf(body.defaultCountryCode).slice(0, 4) || "91")
      : saved.defaultCountryCode;
    const dialer = DIALERS.includes(String(body.dialer)) ? String(body.dialer) : saved.dialer;
    const ringSeconds = given("ringSeconds")
      ? Math.max(10, Math.min(120, Math.round(Number(body.ringSeconds) || 30)))
      : saved.ringSeconds;
    const followUpMode = FOLLOW_UP_MODES.includes(String(body.followUpMode)) ? String(body.followUpMode) : saved.followUpMode;
    const detectByReturn = given("detectByReturn") ? body.detectByReturn !== false : saved.detectByReturn;
    // The two bands must not cross, or every call would land in the "ask me" gap
    // the wrong way round.
    const noAnswerUnder = given("noAnswerUnderSeconds")
      ? Math.max(3, Math.min(300, Math.round(Number(body.noAnswerUnderSeconds) || 20)))
      : saved.noAnswerUnderSeconds;
    const answeredOver = Math.max(noAnswerUnder + 1, given("answeredOverSeconds")
      ? Math.max(5, Math.min(600, Math.round(Number(body.answeredOverSeconds) || 45)))
      : saved.answeredOverSeconds);
    const keep = (key, savedValue, max) => (given(key) ? norm(body[key], max) : savedValue);
    // An empty auth token means "leave the saved one alone" — the page never receives
    // it, so it cannot send it back, and blanking the field would otherwise wipe it.
    const existing = await plivoCredentials(req.user.id);
    const plivoAuthToken = norm(body.plivoAuthToken, 160) || existing.authToken;
    const plivoAuthId = keep("plivoAuthId", existing.authId, 80);
    const plivoAppId = keep("plivoAppId", existing.appId, 80);
    const plivoEndpoint = keep("plivoEndpoint", existing.endpoint, 80);
    const plivoCallerId = given("plivoCallerId") ? digitsOf(body.plivoCallerId).slice(0, 20) : existing.callerId;
    if (dialer === "plivo") {
      const missing = [
        [plivoAuthId, "Auth ID"],
        [plivoAuthToken, "Auth Token"],
        [plivoEndpoint, "endpoint username"],
        [plivoCallerId, "caller ID number"],
      ].filter(([value]) => !value).map(([, label]) => label);
      if (missing.length) {
        return res.status(400).json({ error: `Browser calling needs your Plivo ${missing.join(", ")}.` });
      }
    }
    await store.pool.query(
      `INSERT INTO calling_crm_settings
         (user_id, bot_id, message_template, auto_no_answer_minutes, follow_up_enabled,
          default_country_code, meta_template_name, meta_template_language,
          dialer, ring_seconds, plivo_auth_id, plivo_auth_token, plivo_app_id,
          plivo_endpoint, plivo_caller_id, detect_by_return, no_answer_under_seconds,
          answered_over_seconds, follow_up_mode)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
       ON CONFLICT (user_id) DO UPDATE SET
         bot_id=$2, message_template=$3, auto_no_answer_minutes=$4, follow_up_enabled=$5,
         default_country_code=$6, meta_template_name=$7, meta_template_language=$8,
         dialer=$9, ring_seconds=$10, plivo_auth_id=$11, plivo_auth_token=$12,
         plivo_app_id=$13, plivo_endpoint=$14, plivo_caller_id=$15,
         detect_by_return=$16, no_answer_under_seconds=$17, answered_over_seconds=$18,
         follow_up_mode=$19, updated_at=now()`,
      [req.user.id, botId, template, minutes, body.followUpEnabled !== false, countryCode,
       keep("metaTemplateName", saved.metaTemplateName, 120),
       (given("metaTemplateLanguage") ? norm(body.metaTemplateLanguage, 12) : saved.metaTemplateLanguage) || "en",
       dialer, ringSeconds, plivoAuthId, plivoAuthToken, plivoAppId, plivoEndpoint, plivoCallerId,
       detectByReturn, noAnswerUnder, answeredOver, followUpMode]
    );
    res.json({ settings: await loadSettings(req.user.id) });
  }));

  /** A fresh code for a handset to claim. Any older unclaimed code is retired. */
  router.post("/pair/code", wrap(async (req, res) => {
    await ready();
    await store.pool.query(
      "DELETE FROM calling_crm_pairings WHERE user_id=$1 AND (claimed_at IS NOT NULL OR expires_at < now())",
      [req.user.id]);
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    await store.pool.query(
      `INSERT INTO calling_crm_pairings (code, user_id, label, expires_at)
       VALUES ($1,$2,$3, now() + make_interval(mins => $4))
       ON CONFLICT (code) DO UPDATE SET user_id=$2, label=$3, created_at=now(),
         expires_at=now() + make_interval(mins => $4), claimed_at=NULL`,
      [code, req.user.id, norm(req.body?.label, 60), PAIR_WINDOW_MINUTES]);
    res.status(201).json({ code, expiresInMinutes: PAIR_WINDOW_MINUTES });
  }));

  // The page logs into Plivo with this, never with the account credentials.
  router.post("/voice/token", wrap(async (req, res) => {
    await ready();
    const settings = await loadSettings(req.user.id);
    if (settings.dialer !== "plivo") return res.status(400).json({ error: "Browser calling is switched off." });
    try {
      const creds = await plivoCredentials(req.user.id);
      const { token, expiresAt } = await plivo.mintAccessToken(creds);
      res.json({ token, expiresAt, callerId: creds.callerId, endpoint: creds.endpoint });
    } catch (error) {
      res.status(502).json({ error: String(error.message || error).slice(0, 300) });
    }
  }));

  router.get("/contacts", wrap(async (req, res) => {
    await ready();
    // Self-healing: a stale pending call is resolved on the way to reading the table,
    // so the feature still closes its loop on a host with no cron at all.
    sweepPendingCalls().catch(() => {});

    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const status = CONTACT_STATUSES.includes(String(req.query.status)) ? String(req.query.status) : "";
    const search = norm(req.query.q, 80);
    // "due" is the telecaller's working view: everyone whose callback time has come
    // and who is still worth ringing, soonest first.
    const dueView = String(req.query.view) === "due";
    const filters = ["user_id = $1"];
    const params = [req.user.id];
    if (status) { params.push(status); filters.push(`status = $${params.length}`); }
    if (dueView) filters.push(`scheduled_at IS NOT NULL AND scheduled_at <= now() AND status <> ALL('{${CLOSED_STATUSES.join(",")}}'::text[])`);
    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      filters.push(`(lower(name) LIKE $${params.length} OR lower(company) LIKE $${params.length}
                     OR phone LIKE $${params.length} OR lower(city) LIKE $${params.length})`);
    }
    const where = filters.join(" AND ");

    const [list, total, counts, due] = await Promise.all([
      store.pool.query(
        `SELECT c.*,
                p.id AS pending_call_id, p.dialed_at AS pending_dialed_at,
                f.outcome AS last_call_outcome, f.follow_up_status, f.follow_up_error,
                f.follow_up_text, f.resolved_by AS last_resolved_by, f.resolved_at AS last_resolved_at
           FROM calling_crm_contacts c
           LEFT JOIN LATERAL (
             SELECT id, dialed_at FROM calling_crm_calls
              WHERE contact_id = c.id AND outcome IN ('pending','sweeping','resolving')
              ORDER BY dialed_at DESC LIMIT 1
           ) p ON true
           LEFT JOIN LATERAL (
             SELECT outcome, follow_up_status, follow_up_error, follow_up_text, resolved_by, resolved_at
               FROM calling_crm_calls
              WHERE contact_id = c.id AND resolved_at IS NOT NULL
              ORDER BY resolved_at DESC LIMIT 1
           ) f ON true
          WHERE ${where}
          ORDER BY ${dueView ? "c.scheduled_at ASC" : "c.scheduled_at ASC NULLS LAST, c.created_at DESC"}, c.id
          LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
        params
      ),
      store.pool.query(`SELECT count(*)::int AS n FROM calling_crm_contacts WHERE ${where}`, params),
      store.pool.query(
        `SELECT status, count(*)::int AS n FROM calling_crm_contacts WHERE user_id=$1 GROUP BY status`,
        [req.user.id]
      ),
      // How many callbacks are due right now — the badge the working view carries.
      store.pool.query(
        `SELECT count(*)::int AS n FROM calling_crm_contacts
          WHERE user_id=$1 AND scheduled_at IS NOT NULL AND scheduled_at <= now()
            AND status <> ALL('{${CLOSED_STATUSES.join(",")}}'::text[])`,
        [req.user.id]
      ),
    ]);

    res.json({
      contacts: list.rows,
      total: total.rows[0]?.n || 0,
      page,
      pageSize: PAGE_SIZE,
      counts: Object.fromEntries(counts.rows.map((row) => [row.status, row.n])),
      dueCount: due.rows[0]?.n || 0,
      statuses: CONTACT_STATUSES,
    });
  }));

  router.post("/contacts", wrap(async (req, res) => {
    await ready();
    const settings = await loadSettings(req.user.id);
    const phone = normalizePhone(req.body?.phone, settings.defaultCountryCode);
    if (!phone) return res.status(400).json({ error: "Enter a valid phone number with or without its country code." });
    const { rows } = await store.pool.query(
      `INSERT INTO calling_crm_contacts (id, user_id, name, phone, company, email, city, notes, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'manual')
       ON CONFLICT (user_id, phone) DO NOTHING
       RETURNING *`,
      [id(), req.user.id, norm(req.body?.name, 120), phone, norm(req.body?.company, 160),
       norm(req.body?.email, 160), norm(req.body?.city, 80), norm(req.body?.notes, 600)]
    );
    if (!rows[0]) return res.status(409).json({ error: "That number is already in your calling list." });
    res.status(201).json({ contact: rows[0] });
  }));

  router.patch("/contacts/:id", wrap(async (req, res) => {
    await ready();
    const contact = await getContact(req.user.id, req.params.id);
    if (!contact) return res.status(404).json({ error: "Contact not found." });
    const body = req.body || {};
    const status = CONTACT_STATUSES.includes(String(body.status)) ? String(body.status) : contact.status;
    let phone = contact.phone;
    if (body.phone !== undefined) {
      const settings = await loadSettings(req.user.id);
      phone = normalizePhone(body.phone, settings.defaultCountryCode);
      if (!phone) return res.status(400).json({ error: "Enter a valid phone number." });
    }
    // Absent leaves the callback alone; null or "" clears it; a value sets it.
    let scheduledAt = contact.scheduled_at;
    if (body.scheduledAt !== undefined) {
      if (!body.scheduledAt) scheduledAt = null;
      else {
        const when = new Date(body.scheduledAt);
        if (Number.isNaN(when.getTime())) return res.status(400).json({ error: "That date and time could not be read." });
        scheduledAt = when.toISOString();
      }
    }
    try {
      const { rows } = await store.pool.query(
        `UPDATE calling_crm_contacts
            SET name=$3, phone=$4, company=$5, email=$6, city=$7, notes=$8, status=$9,
                scheduled_at=$10, updated_at=now()
          WHERE id=$1 AND user_id=$2 RETURNING *`,
        [contact.id, req.user.id,
         body.name !== undefined ? norm(body.name, 120) : contact.name,
         phone,
         body.company !== undefined ? norm(body.company, 160) : contact.company,
         body.email !== undefined ? norm(body.email, 160) : contact.email,
         body.city !== undefined ? norm(body.city, 80) : contact.city,
         body.notes !== undefined ? norm(body.notes, 2000) : contact.notes,
         status, scheduledAt]
      );
      res.json({ contact: rows[0] });
    } catch (error) {
      if (error.code === "23505") return res.status(409).json({ error: "Another contact already has that number." });
      throw error;
    }
  }));

  router.delete("/contacts/:id", wrap(async (req, res) => {
    await ready();
    const { rowCount } = await store.pool.query(
      "DELETE FROM calling_crm_contacts WHERE id=$1 AND user_id=$2",
      [String(req.params.id), req.user.id]
    );
    if (!rowCount) return res.status(404).json({ error: "Contact not found." });
    res.json({ ok: true });
  }));

  /* --------------------------- the call itself --------------------------- */

  // Opening the attempt the outcome will be recorded against. How it is actually
  // dialled depends on the dialler: a tel: link the browser hands to the machine, or
  // a WebRTC leg the page places itself and the provider reports back on.
  router.post("/contacts/:id/dial", wrap(async (req, res) => {
    await ready();
    const contact = await getContact(req.user.id, req.params.id);
    if (!contact) return res.status(404).json({ error: "Contact not found." });
    const settings = await loadSettings(req.user.id);

    // One open attempt per contact: a second click replaces the first rather than
    // queueing a second follow-up for the same number.
    await store.pool.query(
      "UPDATE calling_crm_calls SET outcome='cancelled', resolved_by='redial', resolved_at=now() WHERE contact_id=$1 AND outcome='pending'",
      [contact.id]
    );
    const callId = id();
    // Only a provider call needs a public token, and it is the only thing naming the
    // call on a URL the whole internet can reach, so it is a fresh random each time.
    const publicToken = settings.dialer === "plivo" ? crypto.randomBytes(24).toString("base64url") : null;
    await store.pool.query(
      "INSERT INTO calling_crm_calls (id, user_id, contact_id, phone, dialer, public_token) VALUES ($1,$2,$3,$4,$5,$6)",
      [callId, req.user.id, contact.id, contact.phone, settings.dialer, publicToken]
    );
    await store.pool.query(
      "UPDATE calling_crm_contacts SET attempts=attempts+1, last_called_at=now(), updated_at=now() WHERE id=$1",
      [contact.id]
    );
    res.status(201).json({
      call: { id: callId, dialedAt: new Date().toISOString() },
      dialer: settings.dialer,
      // Always sent: if the provider leg will not start, the agent still has a number
      // to ring, and on a phone this is the whole feature.
      dialHref: `tel:+${digitsOf(contact.phone)}`,
      // What the browser SDK dials, and the header that tells the Answer URL which
      // attempt it belongs to.
      plivo: settings.dialer === "plivo" ? {
        to: digitsOf(contact.phone),
        extraHeaders: { "X-PH-Token": publicToken },
        ringSeconds: settings.ringSeconds,
      } : null,
      autoNoAnswerMinutes: settings.autoNoAnswerMinutes,
      followUpEnabled: settings.followUpEnabled && !!settings.botId,
      // What the page needs to read the outcome off the handset: how long away
      // counts as nobody picking up, and how long counts as a conversation.
      detect: settings.dialer === "browser" && settings.detectByReturn ? {
        noAnswerUnderSeconds: settings.noAnswerUnderSeconds,
        answeredOverSeconds: settings.answeredOverSeconds,
      } : null,
    });
  }));

  // What the page polls while a provider call is in flight: the provider, not the
  // agent, decides how this one ends.
  router.get("/calls/:id", wrap(async (req, res) => {
    await ready();
    const { rows } = await store.pool.query(
      `SELECT id, contact_id, outcome, resolved_by, provider_status, duration_seconds,
              follow_up_status, follow_up_error, follow_up_text, dialed_at, resolved_at
         FROM calling_crm_calls WHERE id=$1 AND user_id=$2`,
      [String(req.params.id), req.user.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Call not found." });
    res.json({ call: rows[0] });
  }));

  router.post("/calls/:id/outcome", wrap(async (req, res) => {
    await ready();
    const outcome = String(req.body?.outcome || "");
    if (!CALL_OUTCOMES.includes(outcome)) {
      return res.status(400).json({ error: "Mark the call as answered, no answer, or cancelled." });
    }
    // Claim the row so the sweep cannot resolve the same call at the same moment.
    const { rows } = await store.pool.query(
      "UPDATE calling_crm_calls SET outcome='resolving' WHERE id=$1 AND user_id=$2 AND outcome='pending' RETURNING *",
      [String(req.params.id), req.user.id]
    );
    const call = rows[0];
    if (!call) {
      const existing = await store.pool.query(
        "SELECT outcome, follow_up_status, follow_up_error FROM calling_crm_calls WHERE id=$1 AND user_id=$2",
        [String(req.params.id), req.user.id]
      );
      if (!existing.rows[0]) return res.status(404).json({ error: "Call not found." });
      // Already settled — most often the sweep got there first. Report, don't re-send.
      return res.status(409).json({
        error: "This call was already marked " + String(existing.rows[0].outcome).replace("_", " ") + ".",
        call: existing.rows[0],
      });
    }
    // Where the answer came from, because the three sources are not equally sure.
    // "call-log" is the handset's own record of the call and is simply correct.
    // "return-timing" is the web page measuring how long the agent was away, which
    // is a good guess and no more. Anything else is a person who tapped a button.
    const DETECTORS = ["call-log", "return-timing"];
    const decidedBy = DETECTORS.includes(req.body?.detectedBy) ? req.body.detectedBy : "agent";
    let followUp;
    try {
      followUp = await resolveCall(call, outcome, decidedBy, req.body?.durationSeconds, req.body?.awaySeconds);
    } catch (error) {
      await store.pool.query("UPDATE calling_crm_calls SET outcome='pending' WHERE id=$1", [call.id]).catch(() => {});
      throw error;
    }
    const contact = await getContact(req.user.id, call.contact_id);
    res.json({ ok: true, outcome, followUp, contact });
  }));

  router.get("/contacts/:id/calls", wrap(async (req, res) => {
    await ready();
    const contact = await getContact(req.user.id, req.params.id);
    if (!contact) return res.status(404).json({ error: "Contact not found." });
    const { rows } = await store.pool.query(
      `SELECT id, outcome, resolved_by, duration_seconds, away_seconds, follow_up_status,
              follow_up_error, follow_up_text, dialed_at, resolved_at
         FROM calling_crm_calls WHERE contact_id=$1 ORDER BY dialed_at DESC LIMIT 25`,
      [contact.id]
    );
    res.json({ calls: rows });
  }));

  /* -------------------------------- import -------------------------------- */

  router.post("/import",
    express.raw({ type: ["application/octet-stream", "text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], limit: MAX_IMPORT_BYTES }),
    wrap(async (req, res) => {
      await ready();
      if (!Buffer.isBuffer(req.body) || !req.body.length) {
        return res.status(400).json({ error: "Choose an .xlsx or .csv file to import." });
      }
      const fileName = decodeURIComponent(String(req.get("x-file-name") || "")).slice(0, 180);
      let rows;
      try {
        rows = readSheet(req.body, fileName);
      } catch (error) {
        return res.status(400).json({ error: String(error.message || "This file could not be read.") });
      }
      if (!rows.length) return res.status(400).json({ error: "That file had no rows in it." });
      if (rows.length > MAX_IMPORT_ROWS + 1) {
        return res.status(413).json({ error: `This file has ${rows.length} rows. Import up to ${MAX_IMPORT_ROWS} at a time.` });
      }

      const { mapping, firstDataRow } = mapColumns(rows);
      if (mapping.phone === undefined) {
        return res.status(400).json({
          error: "No phone number column was found. Name the column \"Phone\" (or Mobile / Contact Number) and import again.",
          columns: (rows[0] || []).slice(0, 25),
        });
      }

      const settings = await loadSettings(req.user.id);
      const pick = (row, key) => (mapping[key] === undefined ? "" : String(row[mapping[key]] ?? ""));
      const seen = new Set();
      const values = [];
      let invalid = 0, repeatedInFile = 0;
      for (const row of rows.slice(firstDataRow)) {
        const phone = normalizePhone(pick(row, "phone"), settings.defaultCountryCode);
        if (!phone) { invalid++; continue; }
        if (seen.has(phone)) { repeatedInFile++; continue; }
        seen.add(phone);
        values.push([id(), req.user.id, norm(pick(row, "name"), 120), phone, norm(pick(row, "company"), 160),
                     norm(pick(row, "email"), 160), norm(pick(row, "city"), 80), norm(pick(row, "notes"), 600)]);
      }
      if (!values.length) {
        return res.status(400).json({ error: `No valid phone numbers were found in that file (${invalid} rows could not be read as a number).` });
      }

      // One statement per 500 rows; a 20k-row list is 40 round trips, not 20,000.
      let imported = 0;
      for (let at = 0; at < values.length; at += 500) {
        const chunk = values.slice(at, at + 500);
        const placeholders = chunk.map((_, row) =>
          `($${row * 8 + 1},$${row * 8 + 2},$${row * 8 + 3},$${row * 8 + 4},$${row * 8 + 5},$${row * 8 + 6},$${row * 8 + 7},$${row * 8 + 8},'import')`
        ).join(",");
        const { rowCount } = await store.pool.query(
          `INSERT INTO calling_crm_contacts (id, user_id, name, phone, company, email, city, notes, source)
           VALUES ${placeholders} ON CONFLICT (user_id, phone) DO NOTHING`,
          chunk.flat()
        );
        imported += rowCount;
      }

      res.status(201).json({
        imported,
        alreadyInList: values.length - imported,
        repeatedInFile,
        invalid,
        rowsRead: rows.length - firstDataRow,
        mappedColumns: Object.fromEntries(Object.entries(mapping)
          .map(([field, column]) => [field, (firstDataRow ? norm(rows[0]?.[column], 60) : "") || `column ${column + 1}`])),
      });
    }));

  return { router, sweepPendingCalls };
};

module.exports.DEFAULT_TEMPLATE = DEFAULT_TEMPLATE;
module.exports.normalizePhone = normalizePhone;
module.exports.mapColumns = mapColumns;
module.exports.renderTemplate = renderTemplate;
module.exports.recipientFor = recipientFor;
