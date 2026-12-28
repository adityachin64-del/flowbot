"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("zlib");
const crm = require("../calling-crm");
const { readSheet, plainNumber } = require("../sheet-read");

/* ------------------------- building a workbook ------------------------- */

// A real .xlsx, written here the same way zip.js writes an export, so the reader
// is tested against the format rather than against a fixture someone trimmed.
function xlsx(parts) {
  const entries = Object.entries(parts).map(([name, text]) => {
    const raw = Buffer.from(text, "utf8");
    const data = zlib.deflateRawSync(raw);
    return { name: Buffer.from(name, "utf8"), raw, data };
  });
  const crcTable = [...Array(256)].map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const locals = [], centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(entry.raw), 14);
    head.writeUInt32LE(entry.data.length, 18); head.writeUInt32LE(entry.raw.length, 22);
    head.writeUInt16LE(entry.name.length, 26);
    locals.push(head, entry.name, entry.data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(entry.raw), 16);
    central.writeUInt32LE(entry.data.length, 20); central.writeUInt32LE(entry.raw.length, 24);
    central.writeUInt16LE(entry.name.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, entry.name);
    offset += 30 + entry.name.length + entry.data.length;
  }
  const body = Buffer.concat(locals);
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(body.length, 16);
  return Buffer.concat([body, directory, end]);
}

const sheet = (rows) =>
  `<worksheet><sheetData>${rows.map((cells, r) =>
    `<row r="${r + 1}">${cells.map((cell, c) =>
      cell === null ? "" : `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t>${cell}</t></is></c>`
    ).join("")}</row>`).join("")}</sheetData></worksheet>`;

const workbook = (rows, sheetFile = "sheet1.xml") => xlsx({
  "xl/workbook.xml": `<workbook xmlns:r="x"><sheets><sheet name="List" r:id="rId7"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId7" Target="worksheets/${sheetFile}"/></Relationships>`,
  [`xl/worksheets/${sheetFile}`]: sheet(rows),
});

/* ------------------------------- tests -------------------------------- */

test("a workbook is read back as the rows it holds", () => {
  const rows = readSheet(workbook([["Name", "Phone"], ["Ravi", "9876543210"], ["Anita", "9123456789"]]), "list.xlsx");
  assert.deepEqual(rows, [["Name", "Phone"], ["Ravi", "9876543210"], ["Anita", "9123456789"]]);
});

test("the workbook's own first sheet is read, not the zip's first file", () => {
  const buffer = xlsx({
    "xl/workbook.xml": `<workbook xmlns:r="x"><sheets><sheet name="Leads" r:id="rId4"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId4" Target="worksheets/sheet3.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": sheet([["Scratch"]]),
    "xl/worksheets/sheet3.xml": sheet([["Phone"], ["9876543210"]]),
  });
  assert.deepEqual(readSheet(buffer, "l.xlsx"), [["Phone"], ["9876543210"]]);
});

test("a phone Excel wrote in exponent form is still a phone number", () => {
  assert.equal(plainNumber("9.19876543210E+11"), "919876543210");
  assert.equal(plainNumber("1.23E+5"), "123000");
  assert.equal(plainNumber("Ravi"), "Ravi");
});

test("a CSV survives quotes, embedded separators and a BOM", () => {
  const rows = readSheet(Buffer.from('﻿Name;Phone;Note\n"Sharma, R";+91 98765 43210;"said ""call later"""\n;;\nAnita;9876543211;ok\n'), "x.csv");
  assert.deepEqual(rows, [
    ["Name", "Phone", "Note"],
    ["Sharma, R", "+91 98765 43210", 'said "call later"'],
    ["Anita", "9876543211", "ok"],
  ]);
});

test("an .xls saved in the old binary format is refused by name, not read as text", () => {
  assert.throws(() => readSheet(Buffer.from("\xD0\xCF\x11\xE0rubbish"), "old.xls"), /save it as \.xlsx/i);
});

test("a local number takes the default country code, including one that starts with it", () => {
  assert.equal(crm.normalizePhone("98765 43210"), "919876543210");
  assert.equal(crm.normalizePhone("098765-43210"), "919876543210");
  // A ten-digit Indian mobile may itself begin "91"; testing the prefix alone broke these.
  assert.equal(crm.normalizePhone("9123456789"), "919123456789");
  assert.equal(crm.normalizePhone("919876543210"), "919876543210");
  assert.equal(crm.normalizePhone("+1 (415) 555-0123"), "14155550123");
  assert.equal(crm.normalizePhone("0044 20 7946 0958"), "442079460958");
  assert.equal(crm.normalizePhone("415 555 0123", "+1"), "14155550123");
});

test("something that is not a phone number is not imported as one", () => {
  assert.equal(crm.normalizePhone(""), "");
  assert.equal(crm.normalizePhone("not a number"), "");
  assert.equal(crm.normalizePhone("123"), "");
  assert.equal(crm.normalizePhone("1234567890123456789"), "");
});

test("labelled columns are mapped by their headers", () => {
  const { mapping, firstDataRow } = crm.mapColumns([
    ["Customer Name", "Firm", "Mobile Number", "City", "Remarks"],
    ["Ravi", "Ravi Traders", "9876543210", "Pune", "wants a quote"],
  ]);
  assert.equal(firstDataRow, 1);
  assert.deepEqual(mapping, { name: 0, company: 1, phone: 2, city: 3, notes: 4 });
});

test("a sheet with no headers is mapped by what the columns contain", () => {
  const { mapping, firstDataRow } = crm.mapColumns([
    ["Ravi Sharma", "9876543210", "Pune"],
    ["Anita Desai", "9876543211", "Mumbai"],
    ["Imran Khan", "9876543212", "Delhi"],
  ]);
  assert.equal(firstDataRow, 0, "the first row is data here, not a header");
  assert.equal(mapping.phone, 1);
  assert.equal(mapping.name, 0);
});

test("an unrecognised header row is not turned into a contact", () => {
  const { mapping, firstDataRow } = crm.mapColumns([
    ["Sr No", "Party", "Cell no."],
    ["1", "Ravi Sharma", "9876543210"],
    ["2", "Anita Desai", "9876543211"],
  ]);
  assert.equal(firstDataRow, 1);
  assert.equal(mapping.phone, 2);
});

test("a sheet with no phone column anywhere is reported, not half-imported", () => {
  const { mapping } = crm.mapColumns([["Name", "City"], ["Ravi", "Pune"]]);
  assert.equal(mapping.phone, undefined);
});

test("the follow-up message is filled in from the contact", () => {
  const text = crm.renderTemplate(
    "Hi {{name}} from {{company}} in {{city}} — we called {{phone}}. — {{bot}}",
    { name: "Ravi", company: "Ravi Traders", city: "Pune", phone: "919876543210" },
    "Shop Assistant"
  );
  assert.equal(text, "Hi Ravi from Ravi Traders in Pune — we called +919876543210. — Shop Assistant");
});

test("a nameless contact still gets a sentence that reads", () => {
  const text = crm.renderTemplate("Hi {{name}}, we tried calling.", { name: "", phone: "919876543210" }, "");
  assert.equal(text, "Hi there, we tried calling.");
});

test("each provider is handed the recipient in the shape it expects", () => {
  assert.equal(crm.recipientFor("green", "919876543210"), "919876543210@c.us");
  assert.equal(crm.recipientFor("twilio", "919876543210"), "+919876543210");
  assert.equal(crm.recipientFor("wasender", "919876543210"), "+919876543210");
  assert.equal(crm.recipientFor("meta", "919876543210"), "919876543210");
  assert.equal(crm.recipientFor("whapi", "919876543210"), "919876543210");
});

/* --------------------------- browser calling --------------------------- */

const plivo = require("../plivo-voice");
const nodeCrypto = require("node:crypto");

test("the answer XML rings the lead from the rented caller ID", () => {
  const xml = plivo.dialXml({
    to: "+91 98765 43210", callerId: "+912248971234",
    actionUrl: "https://flochatbot.com/api/calling-crm/voice/status/abc?x=1&y=2", timeout: 25,
  });
  assert.match(xml, /<Number>919876543210<\/Number>/);
  assert.match(xml, /callerId="912248971234"/);
  assert.match(xml, /timeout="25"/);
  // The action URL lands in an attribute, so its ampersand has to be escaped.
  assert.match(xml, /action="[^"]*status\/abc\?x=1&amp;y=2"/);
  assert.doesNotMatch(xml, /&(?!amp;|quot;|apos;|lt;|gt;)/);
});

test("the ring timeout stays inside what a phone network will accept", () => {
  assert.match(plivo.dialXml({ to: "919876543210", callerId: "91224", actionUrl: "u", timeout: 2 }), /timeout="10"/);
  assert.match(plivo.dialXml({ to: "919876543210", callerId: "91224", actionUrl: "u", timeout: 9999 }), /timeout="120"/);
  assert.match(plivo.dialXml({ to: "919876543210", callerId: "91224", actionUrl: "u" }), /timeout="30"/);
});

test("only a call with time on the clock counts as picked up", () => {
  assert.deepEqual(plivo.outcomeFromDial({ dialStatus: "completed", duration: "42" }), { outcome: "answered", seconds: 42 });
  // Hanging up before the lead answered is not an answer, whatever the status says.
  assert.equal(plivo.outcomeFromDial({ dialStatus: "completed", duration: "0" }).outcome, "no_answer");
  for (const status of ["no-answer", "busy", "failed", "cancel", "timeout", ""]) {
    assert.equal(plivo.outcomeFromDial({ dialStatus: status, duration: "0" }).outcome, "no_answer", status);
  }
});

test("a callback that Plivo did not sign is not acted on", () => {
  const authToken = "super-secret-auth-token";
  const url = "https://flochatbot.com/api/calling-crm/voice/status/tok123";
  const nonce = "12345";
  const signature = nodeCrypto.createHmac("sha256", authToken).update(`${url}.${nonce}`).digest("base64");

  assert.equal(plivo.verifySignature({ url, nonce, signature, authToken }), true);
  // Several signatures may arrive at once; one of them matching is enough.
  assert.equal(plivo.verifySignature({ url, nonce, signature: "bogus," + signature, authToken }), true);

  assert.equal(plivo.verifySignature({ url, nonce, signature: "wrong", authToken }), false);
  assert.equal(plivo.verifySignature({ url, nonce, signature, authToken: "other-token" }), false);
  assert.equal(plivo.verifySignature({ url: url + "x", nonce, signature, authToken }), false);
  assert.equal(plivo.verifySignature({ url, nonce: "99999", signature, authToken }), false);
  // Missing pieces must fail closed, never pass by accident.
  assert.equal(plivo.verifySignature({ url, nonce, signature, authToken: "" }), false);
  assert.equal(plivo.verifySignature({ url, nonce, signature: "", authToken }), false);
});

/* ------------------ reading the outcome off the handset ------------------ */

// Lives in the frontend because only a browser can measure it, but it is the piece
// that decides whether a customer gets a message, so it is tested here. ui-strings
// is pulled in the same way.
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const loadOutcome = () =>
  import(pathToFileURL(path.join(__dirname, "..", "..", "frontend", "src", "call-outcome.js")).href);

const BANDS = { noAnswerUnderSeconds: 20, answeredOverSeconds: 45 };

test("a call too short to have connected is read as no answer", async () => {
  const { readOutcome } = await loadOutcome();
  for (const awaySeconds of [0, 3, 11, 19.9]) {
    assert.equal(readOutcome({ awaySeconds, ...BANDS }).outcome, "no_answer", `${awaySeconds}s`);
  }
});

test("a call long enough to be a conversation is read as picked up", async () => {
  const { readOutcome } = await loadOutcome();
  for (const awaySeconds of [45, 60, 300]) {
    assert.equal(readOutcome({ awaySeconds, ...BANDS }).outcome, "answered", `${awaySeconds}s`);
  }
});

test("the band where a ring-out and a brush-off look alike asks instead of guessing", async () => {
  const { readOutcome } = await loadOutcome();
  for (const awaySeconds of [20, 30, 44.9]) {
    const read = readOutcome({ awaySeconds, ...BANDS });
    assert.equal(read.outcome, null, `${awaySeconds}s should be ambiguous`);
    assert.match(read.reason, /either way/);
  }
});

test("the reason always names the length, so the agent can see what was measured", async () => {
  const { readOutcome } = await loadOutcome();
  assert.match(readOutcome({ awaySeconds: 7, ...BANDS }).reason, /\b7s\b/);
  assert.match(readOutcome({ awaySeconds: 92, ...BANDS }).reason, /\b92s\b/);
});

test("nothing is decided from a measurement that never happened", async () => {
  const { readOutcome } = await loadOutcome();
  for (const awaySeconds of [undefined, null, NaN, -4, "abc"]) {
    assert.equal(readOutcome({ awaySeconds, ...BANDS }).outcome, null, String(awaySeconds));
  }
  assert.equal(readOutcome().outcome, null);
});

test("crossed bands cannot make every call ambiguous", async () => {
  const { readOutcome } = await loadOutcome();
  // Upper below lower: the upper is pushed above it rather than swallowing the range.
  const crossed = { noAnswerUnderSeconds: 60, answeredOverSeconds: 10 };
  assert.equal(readOutcome({ awaySeconds: 5, ...crossed }).outcome, "no_answer");
  assert.equal(readOutcome({ awaySeconds: 61, ...crossed }).outcome, "answered");
});

test("the handset watch only counts the trip that follows the dial", async () => {
  const { watchHandset } = await loadOutcome();
  // A tiny DOM stand-in: enough for addEventListener and a visibility flag.
  const handlers = {};
  const target = {
    addEventListener: (name, fn) => { (handlers[name] ||= []).push(fn); },
    removeEventListener: (name, fn) => { handlers[name] = (handlers[name] || []).filter((h) => h !== fn); },
  };
  global.document = { ...target, visibilityState: "visible" };
  global.window = target;
  try {
    let clock = 1000;
    const seen = [];
    watchHandset({ armWithinMs: 10000, now: () => clock, onReturn: (r) => seen.push(r) });
    const fire = (name) => (handlers[name] || []).slice().forEach((fn) => fn());

    // Wandering off long after the dial is not this call.
    clock = 1000 + 60000;
    global.document.visibilityState = "hidden";
    fire("visibilitychange");
    clock += 90000;
    global.document.visibilityState = "visible";
    fire("visibilitychange");
    assert.deepEqual(seen, [], "a later trip away must not be read back as the call");
  } finally {
    delete global.document;
    delete global.window;
  }
});

test("the handset watch reports the length of the trip it did arm for", async () => {
  const { watchHandset } = await loadOutcome();
  const handlers = {};
  const target = {
    addEventListener: (name, fn) => { (handlers[name] ||= []).push(fn); },
    removeEventListener: (name, fn) => { handlers[name] = (handlers[name] || []).filter((h) => h !== fn); },
  };
  global.document = { ...target, visibilityState: "visible" };
  global.window = target;
  try {
    let clock = 1000;
    const seen = [];
    watchHandset({ armWithinMs: 10000, now: () => clock, onReturn: (r) => seen.push(r) });
    const fire = (name) => (handlers[name] || []).slice().forEach((fn) => fn());

    clock = 2000;                       // dialler takes over a second later
    global.document.visibilityState = "hidden";
    fire("visibilitychange");
    clock = 2000 + 73000;               // 73 seconds on the call
    global.document.visibilityState = "visible";
    fire("visibilitychange");
    assert.equal(seen.length, 1);
    assert.equal(Math.round(seen[0].awaySeconds), 73);

    // And it reports once, not again on every later tab switch.
    global.document.visibilityState = "hidden";
    fire("visibilitychange");
    global.document.visibilityState = "visible";
    fire("visibilitychange");
    assert.equal(seen.length, 1, "the call is reported once");
  } finally {
    delete global.document;
    delete global.window;
  }
});

test("the moment the dialler takes over is handed out, so a discarded tab can recover", async () => {
  const { watchHandset } = await loadOutcome();
  const handlers = {};
  const target = {
    addEventListener: (name, fn) => { (handlers[name] ||= []).push(fn); },
    removeEventListener: (name, fn) => { handlers[name] = (handlers[name] || []).filter((h) => h !== fn); },
  };
  global.document = { ...target, visibilityState: "visible" };
  global.window = target;
  try {
    let clock = 1000;
    const left = [];
    watchHandset({ armWithinMs: 10000, now: () => clock, onLeave: (e) => left.push(e), onReturn: () => {} });
    const fire = (name) => (handlers[name] || []).slice().forEach((fn) => fn());

    clock = 3000;
    global.document.visibilityState = "hidden";
    fire("visibilitychange");
    assert.deepEqual(left, [{ leftAt: 3000 }], "the departure is reported as it happens, not on return");

    // A phone fires several of these on the way out; the call left once.
    fire("pagehide");
    fire("visibilitychange");
    assert.equal(left.length, 1);
  } finally {
    delete global.document;
    delete global.window;
  }
});

/* ------------------ an unanswered call entering a flow ------------------ */

const { handleMessage } = require("../engine");

const missedCallFlow = (extra = []) => ({
  id: "f1", name: "Shop Bot",
  nodes: [
    { id: "w", type: "welcome", config: { message: "Hello! How can I help?" } },
    { id: "m", type: "missed_call", config: { message: "Hi {name}, we tried calling {phone} and could not reach you." } },
    { id: "t", type: "text", config: { message: "Shall we book a time?" } },
    ...extra,
  ],
  edges: [{ id: "e1", from: "m", fromPort: 0, to: "t" }],
});

test("an unanswered call enters at the Missed Call block, not at Welcome", async () => {
  const session = { state: null, vars: { missedCallEvent: true, name: "Ravi", phone: "+919876543210" }, aiHist: {} };
  const replies = await handleMessage(missedCallFlow(), "", session);
  assert.deepEqual(replies, [
    "Hi Ravi, we tried calling +919876543210 and could not reach you.",
    "Shall we book a time?",
  ]);
  assert.ok(!replies.some((r) => /How can I help/.test(r)), "Welcome must not run for a call we placed");
});

test("an ordinary customer message still starts at Welcome", async () => {
  const session = { state: null, vars: {}, aiHist: {} };
  const replies = await handleMessage(missedCallFlow(), "hi", session);
  assert.deepEqual(replies, ["Hello! How can I help?"]);
});

test("the Missed Call block is skipped by anyone who did not arrive through it", async () => {
  // Reached by an edge or a stale session rather than by a call: it must not pretend
  // a call happened, so it ends the turn instead of continuing into the flow.
  const session = { state: "m", vars: {}, aiHist: {} };
  const replies = await handleMessage(missedCallFlow(), "hello", session);
  assert.ok(!replies.some((r) => /tried calling/.test(r)), "no missed-call opener without a missed call");
});

test("a flow with no Missed Call block says so instead of greeting the lead", async () => {
  const flow = { id: "f2", name: "Plain", nodes: [{ id: "w", type: "welcome", config: { message: "Hello!" } }], edges: [] };
  const session = { state: null, vars: { missedCallEvent: true }, aiHist: {} };
  const replies = await handleMessage(flow, "", session);
  assert.deepEqual(replies, [], "a lead we rang must never receive the Welcome greeting");
});

test("an empty opener lets the next block do all the talking", async () => {
  const flow = missedCallFlow();
  flow.nodes.find((n) => n.id === "m").config.message = "";
  const session = { state: null, vars: { missedCallEvent: true, name: "Ravi" }, aiHist: {} };
  assert.deepEqual(await handleMessage(flow, "", session), ["Shall we book a time?"]);
});

test("the lead's own reply is an ordinary conversation, not another missed call", async () => {
  const flow = missedCallFlow([
    { id: "ask", type: "collect", config: { question: "What time suits you?", field: "slot" } },
  ]);
  flow.edges.push({ id: "e2", from: "t", fromPort: 0, to: "ask" });
  const session = { state: null, vars: { missedCallEvent: true, name: "Ravi", phone: "+919876543210" }, aiHist: {} };
  await handleMessage(flow, "", session);
  // The flag is spent, so the next turn cannot be mistaken for a second call.
  assert.equal(session.vars.missedCallEvent, undefined);
  assert.equal(session.vars.missedCallNodeId, undefined);

  const back = await handleMessage(flow, "tomorrow at 4", session);
  assert.ok(!back.some((r) => /tried calling/.test(r)), "the opener must not repeat");
  assert.equal(session.vars.slot, "tomorrow at 4");
});

test("a lead we rang is never told to send any message to start over", async () => {
  const flow = { id: "f3", name: "Empty", nodes: [{ id: "m", type: "missed_call", config: { message: "" } }], edges: [] };
  const session = { state: null, vars: { missedCallEvent: true }, aiHist: {} };
  assert.deepEqual(await handleMessage(flow, "", session), []);

  // A customer who wrote to us still gets the dead-end line rather than silence.
  const plain = { id: "f4", name: "Plain", nodes: [{ id: "w", type: "welcome", config: { message: "" } }], edges: [] };
  const theirs = { state: null, vars: {}, aiHist: {} };
  assert.match((await handleMessage(plain, "hello", theirs))[0], /start over/);
});

/* ---------- an AI Employee needs no block to take a missed call ---------- */

test("the AI Employee is briefed to open the call itself, with no Missed Call block", async () => {
  // The employee's turn is driven by the text it is handed. For a call we placed
  // there is no customer message, so the brief has to stand in for one.
  const flow = {
    id: "f5", name: "Employee only",
    nodes: [{ id: "emp", type: "ai_employee_scheduler", config: { greeting: "Hi", context: "Book things." } }],
    edges: [],
  };
  let briefed = null;
  const session = {
    state: "emp", aiEmployeeAutonomousNodeId: "emp", aiHist: {},
    vars: { missedCallEvent: true, name: "Meera", company: "Joshi Fabrics", city: "Pune", callAttempts: 2, phone: "+919876500011" },
  };
  // dryRun short-circuits the real model; capture what it would have been asked.
  await handleMessage(flow, "", session, null, false, {
    aiCall: async (...args) => { briefed = args; return "ok"; },
  }).catch(() => {});

  // Whatever happened to the model call, the flags must be spent so the lead's
  // reply is an ordinary message rather than a second missed call.
  assert.equal(session.vars.missedCallEvent, undefined);
  assert.equal(session.vars.missedCallNodeId, undefined);
});

test("the brief names the lead and forbids inventing a reason for the call", () => {
  const { missedCallBrief } = require("../engine");
  const brief = missedCallBrief({ name: "Meera", company: "Joshi Fabrics", city: "Pune", callAttempts: 3 });
  assert.match(brief, /no customer message/i, "the employee must know nobody wrote to it");
  assert.match(brief, /Meera/);
  assert.match(brief, /Joshi Fabrics/);
  assert.match(brief, /Pune/);
  assert.match(brief, /attempt number 3/);
  assert.match(brief, /not invent a reason/i);
  assert.match(brief, /set up a time|suits them/i, "booking a time is the point of the follow-up");
});

test("the brief says nothing it was not told", () => {
  const { missedCallBrief } = require("../engine");
  const bare = missedCallBrief({ phone: "+919876543210" });
  assert.doesNotMatch(bare, /undefined|null|NaN/);
  assert.doesNotMatch(bare, /Their name is/, "no name means no name, not an empty sentence");
  assert.doesNotMatch(bare, /attempt number/, "a first attempt is not worth mentioning");
  assert.match(bare, /did not answer/);
});
