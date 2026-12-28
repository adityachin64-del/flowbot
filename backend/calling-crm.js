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
const CALL_OUTCOMES = ["answered", "no_answer", "cancelled"];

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

module.exports = function createCallingCrm(store, auth, { sendToCustomer }) {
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
    };
  }

  async function sendableBots(userId) {
    const { rows } = await store.pool.query(
      `SELECT id, name, provider, active FROM flows
        WHERE (user_id=$1 OR user_id IS NULL) AND provider <> 'widget'
        ORDER BY active DESC, updated_at DESC LIMIT 50`,
      [userId]
    );
    return rows.map((row) => ({ id: row.id, name: row.name, provider: row.provider, active: !!row.active }));
  }

  /* ---------------------------- the follow-up ---------------------------- */

  /**
   * Send the "we tried to reach you" message for one unanswered call.
   * Never throws: the outcome is recorded on the call row either way, because a
   * provider refusing the message must not undo the agent's tap.
   */
  async function sendFollowUp(call, contact, settings) {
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
  async function resolveCall(call, outcome, resolvedBy, durationSeconds) {
    const contactStatus = { answered: "answered", no_answer: "no_answer", cancelled: null }[outcome];
    let followUp = { status: "none", error: "", text: "", botId: null };

    if (outcome === "no_answer") {
      const { rows } = await store.pool.query("SELECT * FROM calling_crm_contacts WHERE id=$1", [call.contact_id]);
      const contact = rows[0];
      if (contact) followUp = await sendFollowUp(call, contact, await loadSettings(call.user_id));
    }

    await store.pool.query(
      `UPDATE calling_crm_calls
          SET outcome=$2, resolved_by=$3, resolved_at=now(), duration_seconds=$4,
              follow_up_status=$5, follow_up_error=$6, follow_up_text=$7, follow_up_bot_id=$8
        WHERE id=$1`,
      [call.id, outcome, resolvedBy, Math.max(0, Math.min(86400, Math.round(Number(durationSeconds) || 0))),
       followUp.status, followUp.error || "", followUp.text || "", followUp.botId || null]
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

  router.use(auth.requireAuth);

  const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);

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
    const botId = norm(body.botId, 80) || null;
    if (botId) {
      const flow = await store.get(botId).catch(() => null);
      if (!flow || (String(flow.userId || "") && String(flow.userId) !== String(req.user.id))) {
        return res.status(400).json({ error: "Choose one of your own bots to send follow-ups from." });
      }
    }
    const template = String(body.messageTemplate ?? "").trim().slice(0, 1200) || DEFAULT_TEMPLATE;
    const minutes = Math.max(0, Math.min(120, Math.round(Number(body.autoNoAnswerMinutes) || 0)));
    const countryCode = "+" + (digitsOf(body.defaultCountryCode).slice(0, 4) || "91");
    await store.pool.query(
      `INSERT INTO calling_crm_settings
         (user_id, bot_id, message_template, auto_no_answer_minutes, follow_up_enabled,
          default_country_code, meta_template_name, meta_template_language)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (user_id) DO UPDATE SET
         bot_id=$2, message_template=$3, auto_no_answer_minutes=$4, follow_up_enabled=$5,
         default_country_code=$6, meta_template_name=$7, meta_template_language=$8, updated_at=now()`,
      [req.user.id, botId, template, minutes, body.followUpEnabled !== false, countryCode,
       norm(body.metaTemplateName, 120), norm(body.metaTemplateLanguage, 12) || "en"]
    );
    res.json({ settings: await loadSettings(req.user.id) });
  }));

  router.get("/contacts", wrap(async (req, res) => {
    await ready();
    // Self-healing: a stale pending call is resolved on the way to reading the table,
    // so the feature still closes its loop on a host with no cron at all.
    sweepPendingCalls().catch(() => {});

    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const status = CONTACT_STATUSES.includes(String(req.query.status)) ? String(req.query.status) : "";
    const search = norm(req.query.q, 80);
    const filters = ["user_id = $1"];
    const params = [req.user.id];
    if (status) { params.push(status); filters.push(`status = $${params.length}`); }
    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      filters.push(`(lower(name) LIKE $${params.length} OR lower(company) LIKE $${params.length}
                     OR phone LIKE $${params.length} OR lower(city) LIKE $${params.length})`);
    }
    const where = filters.join(" AND ");

    const [list, total, counts] = await Promise.all([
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
          ORDER BY c.created_at DESC, c.id
          LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
        params
      ),
      store.pool.query(`SELECT count(*)::int AS n FROM calling_crm_contacts WHERE ${where}`, params),
      store.pool.query(
        `SELECT status, count(*)::int AS n FROM calling_crm_contacts WHERE user_id=$1 GROUP BY status`,
        [req.user.id]
      ),
    ]);

    res.json({
      contacts: list.rows,
      total: total.rows[0]?.n || 0,
      page,
      pageSize: PAGE_SIZE,
      counts: Object.fromEntries(counts.rows.map((row) => [row.status, row.n])),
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
    try {
      const { rows } = await store.pool.query(
        `UPDATE calling_crm_contacts
            SET name=$3, phone=$4, company=$5, email=$6, city=$7, notes=$8, status=$9, updated_at=now()
          WHERE id=$1 AND user_id=$2 RETURNING *`,
        [contact.id, req.user.id,
         body.name !== undefined ? norm(body.name, 120) : contact.name,
         phone,
         body.company !== undefined ? norm(body.company, 160) : contact.company,
         body.email !== undefined ? norm(body.email, 160) : contact.email,
         body.city !== undefined ? norm(body.city, 80) : contact.city,
         body.notes !== undefined ? norm(body.notes, 600) : contact.notes,
         status]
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

  // Opening the dialler is the browser's job — this only opens the attempt that the
  // outcome will be recorded against, and hands back the tel: target to dial.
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
    await store.pool.query(
      "INSERT INTO calling_crm_calls (id, user_id, contact_id, phone) VALUES ($1,$2,$3,$4)",
      [callId, req.user.id, contact.id, contact.phone]
    );
    await store.pool.query(
      "UPDATE calling_crm_contacts SET attempts=attempts+1, last_called_at=now(), updated_at=now() WHERE id=$1",
      [contact.id]
    );
    res.status(201).json({
      call: { id: callId, dialedAt: new Date().toISOString() },
      dialHref: `tel:+${digitsOf(contact.phone)}`,
      autoNoAnswerMinutes: settings.autoNoAnswerMinutes,
      followUpEnabled: settings.followUpEnabled && !!settings.botId,
    });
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
    let followUp;
    try {
      followUp = await resolveCall(call, outcome, "agent", req.body?.durationSeconds);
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
      `SELECT id, outcome, resolved_by, duration_seconds, follow_up_status, follow_up_error,
              follow_up_text, dialed_at, resolved_at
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
