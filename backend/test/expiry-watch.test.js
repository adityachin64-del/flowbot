"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const W = require("../expiry-watch");

const TODAY = "2026-12-22";
const sheet = (...rows) => [["Drug", "Batch", "Quantity", "Expiry Date"], ...rows];
const find = (values, over = {}) =>
  W.dueRows(values, { dateColumn: "Expiry Date", nameColumn: "Drug", daysAhead: 30, today: TODAY, ...over });

test("a date is read the way the owner typed it", () => {
  assert.equal(W.parseDate("2027-03-14"), "2027-03-14");
  assert.equal(W.parseDate("05/01/2027"), "2027-01-05", "day first, as the sheet is written");
  assert.equal(W.parseDate("5-1-2027"), "2027-01-05");
  assert.equal(W.parseDate("28-Dec-2026"), "2026-12-28");
  assert.equal(W.parseDate("28 December 2026"), "2026-12-28");
});

test("a date that is not a date is not guessed at", () => {
  for (const bad of ["next month", "", null, "soon", "2027-02-30", "32/01/2027", "2027-13-01", "Q1 2027"]) {
    assert.equal(W.parseDate(bad), null, String(bad));
  }
});

test("what is due comes back soonest first, expired at the very top", () => {
  const found = find(sheet(
    ["Metformin", "B5", "80", "2028-09-30"],
    ["Paracetamol", "B2", "40", "05/01/2027"],
    ["Cetirizine", "B3", "200", "2026-12-01"],
    ["Azithromycin", "B4", "15", "28-Dec-2026"],
  ));
  assert.deepEqual(found.due.map((r) => r.label), ["Cetirizine", "Azithromycin", "Paracetamol"]);
  assert.deepEqual(found.due.map((r) => r.days), [-21, 6, 14]);
  assert.equal(found.due.length, 3, "the 2028 one is not due yet");
});

test("a date the system cannot read is reported, never skipped", () => {
  // Skipping it quietly is how a box goes out of date behind a system that said
  // everything was fine.
  const found = find(sheet(["Ibuprofen", "B6", "60", "next month"]));
  assert.equal(found.due.length, 0);
  assert.deepEqual(found.unreadable, [{ rowNumber: 2, label: "Ibuprofen", raw: "next month" }]);
});

test("blank rows are not stock", () => {
  assert.equal(find(sheet(["", "", "", ""], ["   ", "", "", ""])).unreadable.length, 0);
});

test("the window is the owner's to choose", () => {
  const stock = sheet(["Amox", "B1", "10", "2027-02-01"]);          // 41 days out
  assert.equal(find(stock).due.length, 0);
  assert.equal(find(stock, { daysAhead: 60 }).due.length, 1);
});

test("a missing expiry column is an error, not an all-clear", () => {
  const found = W.dueRows([["Drug", "Quantity"], ["Amox", "10"]],
    { dateColumn: "Expiry Date", today: TODAY });
  assert.equal(found.error, "no_date_column");
  assert.deepEqual(found.due, []);
});

test("the warning key changes when the stock is replaced", () => {
  const a = W.alertKey("bot", "n1", { label: "Amox", expiry: "2027-01-05" });
  assert.equal(a, W.alertKey("bot", "n1", { label: "amox", expiry: "2027-01-05" }), "case is not a new drug");
  assert.notEqual(a, W.alertKey("bot", "n1", { label: "Amox", expiry: "2027-06-05" }), "a new date warns again");
  assert.notEqual(a, W.alertKey("bot", "n2", { label: "Amox", expiry: "2027-01-05" }));
});

test("nothing due is no message at all", () => {
  assert.equal(W.expiryMessage({ due: [], unreadable: [], sheetName: "Expiry", daysAhead: 30 }), "");
});

test("the message separates what is already gone from what is going", () => {
  const found = find(sheet(
    ["Cetirizine", "B3", "200", "2026-12-01"],
    ["Azithromycin", "B4", "15", "28-Dec-2026"],
  ));
  const text = W.expiryMessage({ ...found, sheetName: "Expiry", daysAhead: 30 });
  assert.match(text, /Already expired \(1\)/);
  assert.match(text, /Cetirizine — EXPIRED 21d ago/);
  assert.match(text, /Within 30 days \(1\)/);
  assert.match(text, /Azithromycin — 6d left/);
  assert.ok(text.indexOf("Already expired") < text.indexOf("Within 30 days"), "expired is read first");
});

test("something expiring today says today, not 0d", () => {
  const text = W.expiryMessage({ due: [{ label: "Amox", expiry: TODAY, days: 0 }], sheetName: "Expiry", daysAhead: 30 });
  assert.match(text, /Amox — expires TODAY/);
});
