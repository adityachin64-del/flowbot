"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../scheduler");

const shop = (startTime = "09:00", endTime = "18:00", timezone = "Asia/Kolkata") => ({
  nodes: [{ id: "h", type: "business_hours", config: { timezone, startTime, endTime } }],
});
// 2026-12-22, 10:00 UTC — 15:30 in Kolkata, inside a 09:00-18:00 shop.
const NOW = new Date("2026-12-22T10:00:00Z");

test("the clock is the shop's, not the server's", () => {
  assert.deepEqual(S.zonedNow("Asia/Kolkata", NOW), { date: "2026-12-22", time: "15:30" });
  assert.deepEqual(S.zonedNow("UTC", NOW), { date: "2026-12-22", time: "10:00" });
  // Far enough west that it is still the previous day there.
  assert.equal(S.zonedNow("America/Los_Angeles", NOW).date, "2026-12-22");
  assert.equal(S.zonedNow("Pacific/Kiritimati", new Date("2026-12-22T20:00:00Z")).date, "2026-12-23");
});

test("midnight reads as 00:00, not 24:00", () => {
  assert.equal(S.zonedNow("UTC", new Date("2026-12-22T00:10:00Z")).time, "00:10");
});

test("a slot inside opening hours is bookable", () => {
  const slot = S.checkSlot(shop(), { date: "2026-12-23", time: "11:00", now: NOW });
  assert.equal(slot.ok, true);
  assert.equal(slot.slotKey, "time:2026-12-23T11:00");
  assert.equal(slot.timezone, "Asia/Kolkata");
});

test("the shop being shut is a refusal with a reason, not a shrug", () => {
  // 03:00 used to book: the date parsed, so the booking went in.
  const night = S.checkSlot(shop(), { date: "2026-12-23", time: "03:00", now: NOW });
  assert.equal(night.ok, false);
  assert.equal(night.reason, "closed");
  assert.equal(night.open, "09:00");
  assert.equal(night.close, "18:00");
  // The closing time itself is already shut.
  assert.equal(S.checkSlot(shop(), { date: "2026-12-23", time: "18:00", now: NOW }).reason, "closed");
  assert.equal(S.checkSlot(shop(), { date: "2026-12-23", time: "17:59", now: NOW }).ok, true);
});

test("an overnight shop is open across midnight", () => {
  const bar = shop("22:00", "02:00");
  assert.equal(S.checkSlot(bar, { date: "2026-12-23", time: "23:30", now: NOW }).ok, true);
  assert.equal(S.checkSlot(bar, { date: "2026-12-23", time: "01:00", now: NOW }).ok, true);
  assert.equal(S.checkSlot(bar, { date: "2026-12-23", time: "15:00", now: NOW }).reason, "closed");
});

test("a time that has gone is refused, today included", () => {
  assert.equal(S.checkSlot(shop(), { date: "2019-04-01", time: "10:00", now: NOW }).reason, "past");
  // 15:30 in Kolkata right now, so 10:00 today is behind us and 16:00 is not.
  assert.equal(S.checkSlot(shop(), { date: "2026-12-22", time: "10:00", now: NOW }).reason, "past");
  assert.equal(S.checkSlot(shop(), { date: "2026-12-22", time: "16:00", now: NOW }).ok, true);
});

test("a whole day can be booked without a time, and the hours do not apply", () => {
  const day = S.checkSlot(shop(), { date: "2026-12-23", time: null, now: NOW });
  assert.equal(day.ok, true);
  assert.equal(day.slotKey, "date:2026-12-23");
  assert.equal(S.checkSlot(shop(), { date: "2026-12-23", time: "", now: NOW }).ok, true);
});

test("nonsense is refused as nonsense, so the employee can ask again", () => {
  assert.equal(S.checkSlot(shop(), { date: "tomorrow", time: "11:00", now: NOW }).reason, "bad_format");
  assert.equal(S.checkSlot(shop(), { date: "2026-13-45", time: "11:00", now: NOW }).reason, "bad_format");
  assert.equal(S.checkSlot(shop(), { date: "2026-12-23", time: "25:00", now: NOW }).reason, "bad_format");
  assert.equal(S.checkSlot(shop(), { date: "2026-12-23", time: "9am", now: NOW }).reason, "bad_format");
});

test("a booking cannot run away into the next decade", () => {
  assert.equal(S.checkSlot(shop(), { date: "2036-01-01", time: "11:00", now: NOW }).reason, "too_far");
  assert.equal(S.checkSlot(shop(), { date: "2027-06-01", time: "11:00", now: NOW }).ok, true);
});

test("a shop with no Business Hours block still books, in a sane zone", () => {
  const bare = { nodes: [] };
  const slot = S.checkSlot(bare, { date: "2026-12-23", time: "03:00", now: NOW });
  assert.equal(slot.ok, true, "unconfigured hours are not a closed shop");
  assert.equal(slot.timezone, "Asia/Kolkata");
  assert.equal(S.businessHours(bare).configured, false);
});

test("a timezone the server cannot read is refused rather than guessed", () => {
  const broken = { nodes: [{ type: "business_hours", config: { timezone: "Mars/Olympus" } }] };
  assert.equal(S.checkSlot(broken, { date: "2026-12-23", time: "11:00", now: NOW }).reason, "bad_timezone");
});
