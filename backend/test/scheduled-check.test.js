"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../scheduled-check");

const block = (...checks) => ({ id: "emp", type: "ai_employee_pro", config: { scheduledChecks: checks } });

test("a check needs something to actually check", () => {
  assert.deepEqual(C.checksOn(block({ instruction: "   " })), []);
  assert.deepEqual(C.checksOn(block({ everyHours: 6 })), []);
  assert.deepEqual(C.checksOn({ config: {} }), []);
  assert.deepEqual(C.checksOn(null), []);
});

test("an interval is bounded, and defaults to once a day", () => {
  const [daily] = C.checksOn(block({ instruction: "check stock" }));
  assert.equal(daily.everyHours, 24);
  // A typo must not put the employee on an hourly timer and bill for it.
  for (const bad of [0, -5, "abc", null, NaN, Infinity]) {
    assert.equal(C.checksOn(block({ instruction: "x", everyHours: bad }))[0].everyHours, C.DEFAULT_HOURS, String(bad));
  }
  assert.equal(C.checksOn(block({ instruction: "x", everyHours: 0.4 }))[0].everyHours, C.MIN_HOURS, "a real but tiny interval is clamped");
  assert.equal(C.checksOn(block({ instruction: "x", everyHours: 99999 }))[0].everyHours, C.MAX_HOURS);
  assert.equal(C.checksOn(block({ instruction: "x", everyHours: "6" }))[0].everyHours, 6);
});

test("checks are numbered when the owner does not name them, and capped", () => {
  const [a, b] = C.checksOn(block({ instruction: "one" }, { instruction: "two" }));
  assert.equal(a.id, "check-1");
  assert.equal(b.id, "check-2");
  assert.equal(C.checksOn(block(...Array.from({ length: 50 }, () => ({ instruction: "x" })))).length, 10);
});

test("a check runs in its own conversation, and the same one each time", () => {
  const first = C.checkContact("emp", "expiry");
  assert.equal(first, C.checkContact("emp", "expiry"), "same thread, so it remembers what it already said");
  assert.notEqual(first, C.checkContact("emp", "lowstock"));
  assert.notEqual(first, C.checkContact("other", "expiry"));
  assert.ok(!first.startsWith("+"), "never collides with a real phone number");
});

test("the employee is told it is reporting to an owner, not serving a customer", () => {
  const text = C.prompt("Read the Expiry tab and list anything expiring within 30 days");
  assert.match(text, /This is not a customer/);
  assert.match(text, /Read the Expiry tab and list anything expiring within 30 days/);
  assert.match(text, /No greeting, no sign-off/);
  assert.match(text, new RegExp(C.NOTHING));
});

test("an employee with nothing to say does not buzz the owner's phone", () => {
  // A check that reports "all good" every morning is a check nobody reads.
  assert.equal(C.reportable([C.NOTHING]), "");
  assert.equal(C.reportable(["  nothing to report.  "]), "");
  assert.equal(C.reportable(["**NOTHING TO REPORT**"]), "");
  assert.equal(C.reportable([""]), "");
  assert.equal(C.reportable([]), "");
  assert.equal(C.reportable(null), "");
});

test("anything it does have to say gets through whole", () => {
  assert.equal(C.reportable(["3 drugs expire this week"]), "3 drugs expire this week");
  assert.equal(C.reportable(["Expired:", "• Amox"]), "Expired:\n\n• Amox");
  // A real report that happens to contain the words is still a report.
  assert.match(C.reportable(["Amox expires Friday. Nothing to report on the rest."]), /Amox expires Friday/);
});
