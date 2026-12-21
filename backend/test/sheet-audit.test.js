"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../sheet-audit");

const AT = new Date("2026-12-22T09:05:00Z");

test("reading the register is not changing it", () => {
  for (const read of ["read", "read_range", "find_rows", "list_sheets", "list_spreadsheets"]) {
    assert.equal(A.isChange(read), false, read);
  }
  for (const write of ["append_rows", "update_rows", "delete_row", "delete_rows", "clear_range", "sort_range"]) {
    assert.ok(A.isChange(write), write);
  }
  assert.equal(A.isChange(undefined), false);
});

test("an addition names who added what, and where", () => {
  const line = A.changeLine({ action: "append_rows", sheetName: "Drugs", actor: "+919876543210",
    values: { Drug: "Amoxicillin 500mg", Quantity: "120" }, at: AT });
  assert.match(line, /\+919876543210 added to Drugs/);
  assert.match(line, /Drug: Amoxicillin 500mg, Quantity: 120/);
  assert.match(line, /2026-12-22 09:05 UTC/);
});

test("a deletion says how much went and on what match", () => {
  const line = A.changeLine({ action: "delete_rows", sheetName: "Drugs", actor: "+91987",
    result: { changed: 2 }, matchColumn: "Drug", matchValue: "Paracetamol", at: AT });
  assert.match(line, /deleted rows from Drugs/);
  assert.match(line, /2 rows/);
  assert.match(line, /where Drug = Paracetamol/);
});

test("one row is a row, not 1 rows", () => {
  assert.match(A.changeLine({ action: "update_rows", sheetName: "Drugs", actor: "x", result: { changed: 1 }, at: AT }), /1 row\b/);
});

test("a log nobody can read protects nobody, so it stays short", () => {
  const line = A.changeLine({ action: "append_rows", sheetName: "D".repeat(200), actor: "a".repeat(200),
    values: Object.fromEntries(Array.from({ length: 30 }, (_, i) => ["column" + i, "value".repeat(40)])), at: AT });
  assert.ok(line.length < 700, "got " + line.length);
  assert.match(line, /…/, "what was cut is shown as cut");
});

test("an unknown action still produces a line rather than nothing", () => {
  assert.match(A.changeLine({ action: "something_new", sheetName: "Drugs", actor: "x", at: AT }), /changed Drugs/);
  assert.match(A.changeLine({ action: "append_rows", at: AT }), /someone added to the sheet/);
});
