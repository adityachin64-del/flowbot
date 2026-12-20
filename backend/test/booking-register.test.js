"use strict";

// Whether a hall is free at a given hour is arithmetic. The employee read a
// 16:00 start as "ending at 4 PM" and sold a slot that was already taken, so
// the arithmetic now lives here where it can be checked.

const test = require("node:test");
const assert = require("node:assert/strict");
const { toMinutes, toClock, dateKey, parseBookings, overlaps, freeWindows, availability, verdictSentence } = require("../booking-register");

const SHEET = [
  ["Name", "Event Name", "Date", "Start Time", "End Time", "Status"],
  ["Aditya", "Birthday Party", "30/12/2026", "14:00", "16:00", "Confirmed"],
  ["Priya", "Reception", "30/12/2026", "17:00", "19:00", "Confirmed"],
  ["Murgi", "Party", "31/12/2026", "16:00", "19:00", "Confirmed"],
];

test("times are read however they were written", () => {
  assert.equal(toMinutes("16:00"), 960);
  assert.equal(toMinutes("4pm"), 960);
  assert.equal(toMinutes("4:00 PM"), 960);
  assert.equal(toMinutes("4.30pm"), 990);
  assert.equal(toMinutes("09:30"), 570);
  assert.equal(toMinutes("12am"), 0);
  assert.equal(toMinutes("12pm"), 720);
  // A bare hour is the sheet's own 24-hour notation, not an afternoon guess.
  assert.equal(toMinutes("16"), 960);
  for (const bad of ["", null, "soon", "25:00", "14:99"]) assert.equal(toMinutes(bad), null, String(bad));
  assert.equal(toClock(960), "16:00");
});

test("dates compare equal however they were written", () => {
  assert.equal(dateKey("30/12/2026"), "2026-12-30");
  assert.equal(dateKey("30-12-2026"), "2026-12-30");
  assert.equal(dateKey("2026-12-30"), "2026-12-30");
  assert.equal(dateKey("5/1/26"), "2026-01-05");
});

test("a 16:00 start is a start, not an ending", () => {
  // The exact mistake: 31 Dec holds 16:00-19:00 and a customer asked for
  // 4pm-7pm. That is the same interval, not a free one.
  const verdict = availability(SHEET, { date: "31/12/2026", start: "4pm", end: "7pm" });
  assert.equal(verdict.free, false);
  assert.equal(verdict.clashes.length, 1);
  assert.equal(verdict.clashes[0].event, "Party");
  assert.equal(verdict.clashes[0].startClock, "16:00");
});

test("touching intervals do not clash", () => {
  // 30 Dec holds 14:00-16:00; 16:00-17:00 begins exactly as it ends.
  assert.equal(availability(SHEET, { date: "30/12/2026", start: "16:00", end: "17:00" }).free, true);
  // And the one before it ends exactly as the booking starts.
  assert.equal(availability(SHEET, { date: "30/12/2026", start: "13:00", end: "14:00" }).free, true);
  assert.equal(overlaps({ start: 100, end: 200 }, { start: 200, end: 300 }), false);
  assert.equal(overlaps({ start: 100, end: 201 }, { start: 200, end: 300 }), true);
});

test("an overlap is caught from either side and from inside", () => {
  const cases = [
    ["15:00", "17:00"], // straddles the end of the 14-16 booking
    ["13:00", "15:00"], // straddles its start
    ["14:30", "15:30"], // sits inside it
    ["13:00", "20:00"], // swallows both bookings that day
  ];
  for (const [start, end] of cases) {
    const verdict = availability(SHEET, { date: "30/12/2026", start, end });
    assert.equal(verdict.free, false, start + "-" + end);
  }
  assert.equal(availability(SHEET, { date: "30/12/2026", start: "13:00", end: "20:00" }).clashes.length, 2);
});

test("a cancelled booking frees its hours", () => {
  const cancelled = SHEET.map((row, i) => (i === 1 ? [...row.slice(0, 5), "Cancelled"] : row));
  assert.equal(availability(cancelled, { date: "30/12/2026", start: "14:00", end: "16:00" }).free, true);
  assert.equal(parseBookings(cancelled).length, 2);
});

test("a day with nothing on it is free all day", () => {
  const verdict = availability(SHEET, { date: "01/01/2027", start: "10:00", end: "12:00" });
  assert.equal(verdict.free, true);
  assert.deepEqual(verdict.freeWindows.map((w) => w.startClock + "-" + w.endClock), ["09:00-23:00"]);
});

test("the open stretches around the bookings are worked out exactly", () => {
  const verdict = availability(SHEET, { date: "30/12/2026", start: "15:00", end: "16:00" });
  assert.deepEqual(verdict.freeWindows.map((w) => w.startClock + "-" + w.endClock),
    ["09:00-14:00", "16:00-17:00", "19:00-23:00"]);
});

test("rows that cannot be read are dropped rather than guessed at", () => {
  const messy = [
    SHEET[0],
    ["Someone", "Thing", "", "14:00", "16:00", "Confirmed"],
    ["Someone", "Thing", "30/12/2026", "", "16:00", "Confirmed"],
    ["Someone", "Thing", "30/12/2026", "18:00", "17:00", "Confirmed"],
    SHEET[1],
  ];
  const bookings = parseBookings(messy);
  assert.equal(bookings.length, 1);
  assert.equal(bookings[0].event, "Birthday Party");
});

test("a sheet without the columns, or a request that cannot be read, answers nothing", () => {
  assert.equal(parseBookings([["Order ID", "Customer"], ["A-1", "Meera"]]), null);
  assert.equal(availability([["Order ID"], ["A-1"]], { date: "30/12/2026", start: "1", end: "2" }), null);
  for (const bad of [{ date: "", start: "14:00", end: "16:00" }, { date: "30/12/2026", start: "later", end: "16:00" },
                     { date: "30/12/2026", start: "16:00", end: "14:00" }]) {
    assert.equal(availability(SHEET, bad), null, JSON.stringify(bad));
  }
});

test("free windows stop at closing time", () => {
  const late = [SHEET[0], ["X", "Y", "02/01/2027", "21:00", "23:00", "Confirmed"]];
  assert.deepEqual(freeWindows(parseBookings(late)).map((w) => toClock(w.start) + "-" + toClock(w.end)),
    ["09:00-21:00"]);
});

// Handing the numbers over and asking for them back in words was not enough: on
// a date holding only 16:00-19:00 the reply offered "09:00 to 14:00", a time
// borrowed from another day. The sentence is written here and quoted instead.

test("the verdict is a finished sentence, in the owner's date format", () => {
  const taken = verdictSentence(availability(SHEET, { date: "31/12/2026", start: "4pm", end: "7pm" }));
  assert.match(taken, /^31\/12\/2026, 16:00 to 19:00, is not available: Party 16:00 to 19:00\./);
  // The windows it offers are the ones actually open on that date, not another's.
  assert.match(taken, /Still open that day: 09:00 to 16:00, 19:00 to 23:00\./);
  assert.equal(/14:00/.test(taken), false, "14:00 belongs to 30 December, not this answer");

  assert.equal(verdictSentence(availability(SHEET, { date: "31/12/2026", start: "8pm", end: "10pm" })),
    "31/12/2026, 20:00 to 22:00, is free.");
});

test("a fully booked day says there is nothing else open", () => {
  const full = [SHEET[0], ["X", "Y", "03/01/2027", "09:00", "23:00", "Confirmed"]];
  const line = verdictSentence(availability(full, { date: "03/01/2027", start: "10:00", end: "12:00" }));
  assert.match(line, /Nothing else is open that day\./);
});

test("two clashes are both named", () => {
  const line = verdictSentence(availability(SHEET, { date: "30/12/2026", start: "13:00", end: "20:00" }));
  assert.match(line, /Birthday Party 14:00 to 16:00, and Reception 17:00 to 19:00/);
});

test("nothing to say when there is no verdict", () => {
  assert.equal(verdictSentence(null), "");
});
