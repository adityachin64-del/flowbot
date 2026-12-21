"use strict";

// Watching a register for dates that are about to matter.
//
// A stock sheet only helps if somebody looks at it. Nobody looks at it. This reads
// the expiry column on a schedule and tells the owner, on WhatsApp, what is about to
// go out of date -- soonest first, because that is the order you act in.
//
// Everything that decides WHAT to warn about is a pure function of the sheet's own
// rows, so it can be tested without a Google account.

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/;
const DMONY = /^(\d{1,2})[\s\-]([A-Za-z]{3,9})[\s\-](\d{4})$/;
const MONTHS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];

const pad = (n) => String(n).padStart(2, "0");
const isRealDate = (y, m, d) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

/**
 * A cell as an ISO date, or null.
 *
 * Owners type dates the way their country does. A pharmacist in Pune writes
 * 14/03/2027 and means March; refusing that would make the feature useless to the
 * person who asked for it. Day-first is assumed for the ambiguous form, because
 * that is what the sheet this was built for uses.
 */
function parseDate(value) {
  const raw = String(value == null ? "" : value).trim();
  if (!raw) return null;
  let m = raw.match(ISO);
  if (m) { const [, y, mo, d] = m.map(Number); return isRealDate(y, mo, d) ? raw : null; }
  m = raw.match(DMY);
  if (m) {
    const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
    return isRealDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  m = raw.match(DMONY);
  if (m) {
    const d = Number(m[1]), mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, y = Number(m[3]);
    return mo && isRealDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  return null;
}

/** Whole days from one ISO date to another; negative once the date has gone. */
const daysBetween = (fromIso, toIso) =>
  Math.round((Date.parse(toIso + "T00:00:00Z") - Date.parse(fromIso + "T00:00:00Z")) / 86400000);

/**
 * The rows worth warning about, soonest first, plus the ones that could not be read.
 *
 * An unreadable expiry date is reported rather than skipped. Silently ignoring it is
 * how a box quietly goes out of date behind a system that said everything was fine.
 */
function dueRows(values, { dateColumn, nameColumn, daysAhead = 30, today }) {
  const rows = Array.isArray(values) ? values : [];
  const headers = (rows[0] || []).map((h) => String(h).trim());
  const dateAt = headers.findIndex((h) => h.toLowerCase() === String(dateColumn || "").trim().toLowerCase());
  if (dateAt < 0) return { error: "no_date_column", headers, due: [], unreadable: [] };
  const nameAt = headers.findIndex((h) => h.toLowerCase() === String(nameColumn || "").trim().toLowerCase());

  const due = [], unreadable = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const label = String((nameAt >= 0 ? row[nameAt] : row[0]) ?? "").trim();
    if (!label && row.every((cell) => String(cell ?? "").trim() === "")) continue;   // blank row
    const iso = parseDate(row[dateAt]);
    if (!iso) { unreadable.push({ rowNumber: i + 1, label, raw: String(row[dateAt] ?? "").trim() }); continue; }
    const days = daysBetween(today, iso);
    if (days <= daysAhead) due.push({ rowNumber: i + 1, label, expiry: iso, days });
  }
  // Soonest first, already-expired at the very top; a stable tiebreak on the label
  // so the same sheet always produces the same message.
  due.sort((a, b) => a.days - b.days || a.label.localeCompare(b.label));
  return { headers, due, unreadable };
}

/** What makes this warning distinct, so it is sent once and not every morning. */
const alertKey = (botId, nodeId, row) =>
  [botId, nodeId, row.label.toLowerCase(), row.expiry].join("|").slice(0, 400);

/** The WhatsApp message, or "" when there is nothing worth saying. */
function expiryMessage({ due, unreadable = [], sheetName, daysAhead, limit = 20 }) {
  if (!due.length && !unreadable.length) return "";
  const lines = [`⚠️ Expiry check — ${sheetName || "stock"}`];
  const expired = due.filter((r) => r.days < 0);
  const soon = due.filter((r) => r.days >= 0);
  const say = (r) => r.days < 0
    ? `• ${r.label} — EXPIRED ${Math.abs(r.days)}d ago (${r.expiry})`
    : r.days === 0 ? `• ${r.label} — expires TODAY (${r.expiry})`
    : `• ${r.label} — ${r.days}d left (${r.expiry})`;
  if (expired.length) lines.push("", `Already expired (${expired.length}):`, ...expired.slice(0, limit).map(say));
  if (soon.length) lines.push("", `Within ${daysAhead} days (${soon.length}):`, ...soon.slice(0, limit).map(say));
  if (due.length > limit * 2) lines.push("", `…and ${due.length - Math.min(due.length, limit * 2)} more.`);
  if (unreadable.length) {
    lines.push("", `Could not read the date on ${unreadable.length} row${unreadable.length === 1 ? "" : "s"}:`);
    lines.push(...unreadable.slice(0, 5).map((r) => `• row ${r.rowNumber} ${r.label ? `(${r.label}) ` : ""}— "${r.raw}"`));
  }
  return lines.join("\n");
}

module.exports = { parseDate, daysBetween, dueRows, alertKey, expiryMessage };
