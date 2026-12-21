"use strict";

// The diary: the bookings table and every rule about what is allowed into it.
//
// Both of those used to live in two places. server.js created the table on its way
// to writing a booking and booking-api.js created it on its way to reading one, with
// different CHECK constraints, so whichever ran first on a fresh database decided
// whether an owner could ever mark a booking completed. The rules were thinner still:
// a date that parsed was a date that booked, which let a customer take 3 AM on a day
// the shop is shut, or a morning that had already gone.

const SLOT_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLOT_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

// A booking has to be far enough ahead to be useful to the business and near enough
// to be real. Constants rather than settings until an owner asks to move them.
const MAX_ADVANCE_DAYS = 365;

let schemaPromise = null;

/**
 * Create the table once per process, not once per request.
 *
 * booking-api.js dropped and recreated the unique slot index on every call, which
 * left a window on each request where nothing stopped two customers taking the same
 * slot. Schema is a startup concern.
 */
function ensureSchema(store) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await store.ready();
      await store.pool.query(`
        CREATE TABLE IF NOT EXISTS ai_employee_bookings (
          id TEXT PRIMARY KEY,
          bot_id TEXT NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
          node_id TEXT NOT NULL,
          contact TEXT NOT NULL DEFAULT '',
          customer_name TEXT NOT NULL DEFAULT '',
          customer_phone TEXT NOT NULL DEFAULT '',
          booking_date DATE NOT NULL,
          booking_time TEXT,
          slot_key TEXT NOT NULL,
          starts_at TIMESTAMPTZ,
          timezone TEXT NOT NULL DEFAULT 'UTC',
          status TEXT NOT NULL DEFAULT 'confirmed'
            CHECK (status IN ('confirmed','completed','cancelled','no_show')),
          notes TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          reminded_at TIMESTAMPTZ
        )
      `);
      // Databases created before this module had the narrower CHECK and some of the
      // later columns. Widen rather than demand a rebuild.
      await store.pool.query(`ALTER TABLE ai_employee_bookings ADD COLUMN IF NOT EXISTS booking_date DATE`);
      await store.pool.query(`ALTER TABLE ai_employee_bookings ADD COLUMN IF NOT EXISTS booking_time TEXT`);
      await store.pool.query(`ALTER TABLE ai_employee_bookings ADD COLUMN IF NOT EXISTS slot_key TEXT`);
      await store.pool.query(`ALTER TABLE ai_employee_bookings ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ`);
      await store.pool.query(`ALTER TABLE ai_employee_bookings ALTER COLUMN starts_at DROP NOT NULL`);
      await store.pool.query(`ALTER TABLE ai_employee_bookings DROP CONSTRAINT IF EXISTS ai_employee_bookings_status_check`);
      await store.pool.query(`ALTER TABLE ai_employee_bookings ADD CONSTRAINT ai_employee_bookings_status_check
        CHECK (status IN ('confirmed','completed','cancelled','no_show'))`);
      await store.pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS ai_employee_bookings_active_slot
        ON ai_employee_bookings (bot_id,node_id,slot_key) WHERE status='confirmed'`);
      await store.pool.query(`CREATE INDEX IF NOT EXISTS ai_employee_bookings_list
        ON ai_employee_bookings (bot_id,node_id,booking_date,booking_time)`);
    })().catch((error) => { schemaPromise = null; throw error; });
  }
  return schemaPromise;
}

/** The shop's clock: whichever Business Hours block carries a timezone. */
function businessHours(flow) {
  const node = (flow?.nodes || []).find((item) => item?.type === "business_hours" && item.config?.timezone);
  const config = node?.config || {};
  const timezone = String(config.timezone || "Asia/Kolkata").trim().slice(0, 80);
  const open = SLOT_TIME.test(String(config.startTime || "")) ? String(config.startTime) : null;
  const close = SLOT_TIME.test(String(config.endTime || "")) ? String(config.endTime) : null;
  return { timezone, open, close, configured: Boolean(node) };
}

/** Today's date and the time of day where the business is, not where the server is. */
function zonedNow(timezone, instant = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(instant).reduce((out, part) => (out[part.type] = part.value, out), {});
  // en-GB gives midnight as 24; the rest of this file speaks 00.
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${hour}:${parts.minute}` };
}

/** Whether a time of day falls inside the opening window, overnight shifts included. */
function withinHours(time, open, close) {
  if (!open || !close || !time) return true;       // nothing configured is not a closed shop
  if (open === close) return true;                 // a zero-width window means all day
  return close > open ? time >= open && time < close : time >= open || time < close;
}

/**
 * Whether this slot may be booked, and if not, which rule said no.
 *
 * The caller used to get a bare "rejected" for a malformed date, a closed shop and a
 * date in 2019 alike, so the employee had nothing to tell the customer but that
 * something went wrong. The reason travels back so it can say which.
 */
function checkSlot(flow, { date, time, now = new Date() }) {
  const { timezone, open, close } = businessHours(flow);
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(now); }
  catch { return { ok: false, reason: "bad_timezone", timezone }; }

  const day = String(date || "").trim();
  const slot = time == null || time === "" ? null : String(time).trim();
  if (!SLOT_DATE.test(day) || Number.isNaN(Date.parse(day + "T00:00:00Z"))) return { ok: false, reason: "bad_format", timezone };
  if (slot && !SLOT_TIME.test(slot)) return { ok: false, reason: "bad_format", timezone };

  const here = zonedNow(timezone, now);
  if (day < here.date) return { ok: false, reason: "past", timezone };
  if (day === here.date && slot && slot <= here.time) return { ok: false, reason: "past", timezone };

  const horizon = new Date(Date.parse(here.date + "T00:00:00Z") + MAX_ADVANCE_DAYS * 86400000)
    .toISOString().slice(0, 10);
  if (day > horizon) return { ok: false, reason: "too_far", timezone, horizon };

  // A whole-day booking is a request for the day, not for a time inside it, so the
  // opening window has nothing to say about it.
  if (slot && !withinHours(slot, open, close)) return { ok: false, reason: "closed", timezone, open, close };

  return { ok: true, timezone, date: day, time: slot, slotKey: slot ? `time:${day}T${slot}` : `date:${day}` };
}

module.exports = { ensureSchema, businessHours, zonedNow, withinHours, checkSlot, SLOT_DATE, SLOT_TIME, MAX_ADVANCE_DAYS };
