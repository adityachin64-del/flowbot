"use strict";

// Whether a hall is free at a given hour is arithmetic, not judgement.
//
// Asked about 4pm-7pm on a date already holding 16:00-19:00, the employee read
// the 16:00 as "ending at 4 PM" and called the slot free. On another turn it
// answered with a Corporate Meeting that does not exist. Both are what happens
// when interval comparison is left to a language model: it is excellent at
// pulling "30th dec 4pm to 7pm" out of a sentence and unreliable at deciding
// whether that overlaps a row.
//
// So the split is that one. The model extracts what the customer asked for, and
// everything below decides what the register says about it.

const DAY_OPENS = 9 * 60;   // 09:00
const DAY_CLOSES = 23 * 60; // 23:00

/** Minutes past midnight, from "14:00", "2:00 PM", "2pm", "2.30pm" or 1430. */
function toMinutes(value) {
  const raw = String(value == null ? "" : value).trim().toLowerCase();
  if (!raw) return null;
  const match = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/.exec(raw);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  const suffix = match[3];
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute > 59) return null;
  if (suffix === "pm" && hour < 12) hour += 12;
  if (suffix === "am" && hour === 12) hour = 0;
  // Without am/pm a bare hour is read as the sheet writes it: 24-hour.
  if (hour > 23) return null;
  return hour * 60 + minute;
}

/** "HH:MM" from minutes, for quoting a time back in the shape the sheet uses. */
function toClock(minutes) {
  const m = Math.max(0, Math.min(24 * 60, Number(minutes) || 0));
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}

/** A date key that compares equal across 30/12/2026, 30-12-2026 and 2026-12-30. */
function dateKey(value) {
  const raw = String(value == null ? "" : value).trim();
  if (!raw) return "";
  const dmy = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(raw);
  if (dmy) {
    const year = dmy[3].length === 2 ? "20" + dmy[3] : dmy[3];
    return year + "-" + dmy[2].padStart(2, "0") + "-" + dmy[1].padStart(2, "0");
  }
  const ymd = /^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/.exec(raw);
  if (ymd) return ymd[1] + "-" + ymd[2].padStart(2, "0") + "-" + ymd[3].padStart(2, "0");
  return raw.toLowerCase();
}

const headerIndex = (headers, ...wanted) => headers.findIndex((header) => {
  const name = String(header).toLowerCase().trim();
  return wanted.some((want) => name === want || name.includes(want));
});

/**
 * The bookings a sheet read actually contains.
 *
 * Rows whose Status is Cancelled are dropped here rather than left for the
 * caller to remember: those hours are free again, and every caller wants them
 * gone. A row missing a usable date or times is dropped too — it cannot block
 * anything, and guessing at what it meant is how a booking gets double sold.
 */
function parseBookings(values) {
  const rows = Array.isArray(values) ? values : [];
  const headers = (rows[0] || []).map((h) => String(h));
  const at = {
    date: headerIndex(headers, "date"),
    start: headerIndex(headers, "start"),
    end: headerIndex(headers, "end"),
    name: headerIndex(headers, "name"),
    event: headerIndex(headers, "event"),
    status: headerIndex(headers, "status"),
  };
  if (at.date < 0 || at.start < 0 || at.end < 0) return null;
  const bookings = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const status = at.status >= 0 ? String(row[at.status] ?? "").trim().toLowerCase() : "";
    if (status === "cancelled" || status === "canceled") continue;
    const start = toMinutes(row[at.start]);
    const end = toMinutes(row[at.end]);
    const date = dateKey(row[at.date]);
    if (!date || start == null || end == null || end <= start) continue;
    bookings.push({
      rowNumber: i + 1,
      date,
      start,
      end,
      name: at.name >= 0 ? String(row[at.name] ?? "").trim() : "",
      event: at.event >= 0 ? String(row[at.event] ?? "").trim() : "",
      status: at.status >= 0 ? String(row[at.status] ?? "").trim() : "",
    });
  }
  return bookings;
}

/** Half-open overlap: a booking ending exactly when another starts is no clash. */
const overlaps = (a, b) => a.start < b.end && a.end > b.start;

/** The open stretches of one day, given what is already booked on it. */
function freeWindows(bookings, opens = DAY_OPENS, closes = DAY_CLOSES) {
  const taken = [...bookings].sort((x, y) => x.start - y.start);
  const windows = [];
  let cursor = opens;
  for (const booking of taken) {
    if (booking.start > cursor) windows.push({ start: cursor, end: Math.min(booking.start, closes) });
    cursor = Math.max(cursor, booking.end);
    if (cursor >= closes) break;
  }
  if (cursor < closes) windows.push({ start: cursor, end: closes });
  return windows.filter((w) => w.end > w.start);
}

/**
 * What the register says about one requested interval.
 *
 * Returns null when the request cannot be read, so the caller falls back to
 * asking rather than answering from a half-understood question.
 */
function availability(values, request) {
  const bookings = parseBookings(values);
  if (!bookings) return null;
  const date = dateKey(request?.date);
  const start = toMinutes(request?.start);
  const end = toMinutes(request?.end);
  if (!date || start == null || end == null || end <= start) return null;

  const onDate = bookings.filter((booking) => booking.date === date);
  const clashes = onDate.filter((booking) => overlaps(booking, { start, end }));
  return {
    date,
    requested: { start, end, startClock: toClock(start), endClock: toClock(end) },
    free: clashes.length === 0,
    clashes: clashes.map((booking) => ({
      ...booking, startClock: toClock(booking.start), endClock: toClock(booking.end),
    })),
    bookingsOnDate: onDate.map((booking) => ({
      ...booking, startClock: toClock(booking.start), endClock: toClock(booking.end),
    })),
    freeWindows: freeWindows(onDate).map((window) => ({
      start: window.start, end: window.end, startClock: toClock(window.start), endClock: toClock(window.end),
    })),
  };
}

/**
 * The verdict as one finished sentence.
 *
 * Handing over the numbers and asking for them back in words was not enough: on
 * a date holding only 16:00-19:00 the reply came back offering "09:00 to 14:00",
 * a time borrowed from another day's row. A model asked to restate figures will
 * sometimes restate different ones, so the figures are written here and quoted
 * rather than described.
 */
const displayDate = (key) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
  // The sheet writes dates the way its owner does; the key is only for comparing.
  return match ? match[3] + "/" + match[2] + "/" + match[1] : String(key || "");
};

function verdictSentence(verdict) {
  if (!verdict) return "";
  const windows = verdict.freeWindows.map((w) => w.startClock + " to " + w.endClock).join(", ");
  const open = verdict.freeWindows.length
    ? " Still open that day: " + windows + "."
    : " Nothing else is open that day.";
  if (verdict.free) {
    return displayDate(verdict.date) + ", " + verdict.requested.startClock + " to " + verdict.requested.endClock + ", is free.";
  }
  const clashes = verdict.clashes
    .map((c) => (c.event || c.name || "a booking") + " " + c.startClock + " to " + c.endClock)
    .join(", and ");
  return displayDate(verdict.date) + ", " + verdict.requested.startClock + " to " + verdict.requested.endClock
    + ", is not available: " + clashes + "." + open;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/**
 * The date and hours a customer asked about, read from their own sentence.
 *
 * The planner is asked for these as fields on the action and leaves them empty
 * often enough that it cannot be relied on -- production logs show a read
 * happening, the headers recognised, and the verdict still null because the
 * date never arrived. "is 31 dec 4pm to 7pm free?" states all three plainly, so
 * they are taken from the sentence rather than requested from a model.
 *
 * A bare day and month resolves to the next such date that has not passed,
 * because nobody books a hall for last March.
 */
function parseRequest(text, now = new Date()) {
  const raw = String(text || "").toLowerCase();
  let date = "";

  const dmy = /\b(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?\b/.exec(raw);
  const named = /\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*,?\s*(\d{4})?\b/.exec(raw)
    || /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})?\b/.exec(raw);

  const resolveYear = (day, month, year) => {
    if (year) return Number(year.length === 2 ? "20" + year : year);
    const thisYear = now.getFullYear();
    const candidate = new Date(thisYear, month - 1, day);
    // Midnight today still counts as today, so only a date already past rolls on.
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return candidate < today ? thisYear + 1 : thisYear;
  };
  const pack = (day, month, year) =>
    String(year) + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");

  if (named) {
    const monthFirst = MONTHS[named[1]] !== undefined;
    const day = Number(monthFirst ? named[2] : named[1]);
    const month = MONTHS[monthFirst ? named[1] : named[2]];
    if (day >= 1 && day <= 31 && month) date = pack(day, month, resolveYear(day, month, named[3]));
  } else if (dmy) {
    const day = Number(dmy[1]), month = Number(dmy[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) date = pack(day, month, resolveYear(day, month, dmy[3]));
  }

  // "4pm to 7pm", "4pm-7pm", "16:00 until 19:00", "4 pm – 7 pm"
  const range = /\b(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\s*(?:to|till|until|[-–—])\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\b/.exec(raw);
  if (!range) return { date, start: "", end: "" };

  let [start, end] = [range[1], range[2]].map((part) => part.replace(/\s+/g, ""));
  // "4 to 7pm" gives the meridiem only once; the first half borrows it.
  const meridiem = /(am|pm)$/.exec(end);
  if (meridiem && !/(am|pm)$/.test(start)) start += meridiem[1];
  return { date, start, end };
}

module.exports = { toMinutes, toClock, dateKey, parseBookings, overlaps, freeWindows, availability, verdictSentence, displayDate, parseRequest, DAY_OPENS, DAY_CLOSES };
