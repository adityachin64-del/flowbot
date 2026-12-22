"use strict";

// Google Sheets operations belong to every AI Employee variant, not just one.
// The link the employee works from is whatever the owner put in the Flow
// description or the uploaded business PDF, so these tests drive each block type
// through a real handleMessage turn and assert the sheet action actually reached
// the execution hook.

const test = require("node:test");
const assert = require("node:assert/strict");
const { handleMessage, canonicalSheetsAction, resolveSheetsActionName, supportedSheetsActions, sheetsPlanProblem, sheetsActionFromPlan, SHEETS_PLAN_SCHEMA, parseModelJson } = require("../engine");
const { findSpreadsheetReferences, appendRowsFrom, matchColumnOutcome, appendPayloadFrom } = require("../google-sheets");
const { AI_EMPLOYEE_TYPES } = require("../ai-employee-types");

const SHEET_URL = "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_ABC/edit#gid=0";
const SHEET_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_ABC";

/** Canned Sarvam/Groq-shaped completion. */
const completion = (content) => ({
  ok: true,
  status: 200,
  json: async () => ({ choices: [{ message: { content } }], usage: {} }),
  text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
});

/** Drive one employee turn with the model stubbed out. */
async function runTurn(type, message, { envelope, nodeConfig = {}, pdfChunks = [], sourcesThrow = false, readAnswer = "That slot is free.",
  sheetValues = [["Date", "Start Time", "End Time"], ["30/12/2026", "14:00", "15:00"]], sessionExtra = null,
  plannerPlan = { reply: "Checking the register.", action: { name: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: null, matchColumn: null, matchValue: null, rows: null } } } = {}) {
  const calls = [];
  const inspections = [];
  const flow = {
    id: "flow-1",
    userId: "owner-1",
    nodes: [{ id: "employee", type, config: { context: "Front desk assistant.", ...nodeConfig } }],
    edges: [],
  };
  const session = { state: "employee", vars: {}, aiEmployeeAutonomousNodeId: "employee", ...(sessionExtra || {}) };

  const hooks = {
    getAiEmployeeMemory: async () => ({
      settings: { enabled: false, captureInstructions: "", tone: "friendly", customTone: "" },
      records: [],
      conversationMemory: null,
    }),
    // Exactly what server.js builds: links scraped from the Flow nodes and the PDF.
    getAiEmployeeGoogleSheetsSources: async () => {
      if (sourcesThrow) throw Object.assign(new Error("remaining connection slots are reserved"), { code: "53300" });
      return findSpreadsheetReferences(flow.nodes, [], [], [], pdfChunks);
    },
    inspectAiEmployeeGoogleSheets: async () => {
      inspections.push(1);
      return {
      spreadsheets: [{ id: SHEET_ID, name: "Sheet_sample", url: SHEET_URL,
        sheets: [{ name: "Bookings", headers: sheetValues[0] || [], sampleRows: sheetValues.slice(1) }] }],
      };
    },
    executeAiEmployeeGoogleSheetsAction: async (action) => {
      calls.push(action);
      return { range: "'Bookings'!A1:C3", values: sheetValues };
    },
  };

  const originalFetch = global.fetch;
  const originalKey = process.env.SARVAM_API_KEY;
  process.env.SARVAM_API_KEY = "test-key";
  // First model call is the employee's own turn; a read then asks the model again
  // to put the returned rows into words.
  const prompts = [];
  global.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    prompts.push(body);
    const sent = JSON.stringify(body.messages || []);
    // Three different calls land here: the employee's own turn, the planner
    // deciding a sheet action, and the step that puts read rows into words.
    if (/data and operations brain/.test(sent)) return completion(JSON.stringify(plannerPlan));
    if (prompts.length === 1) return completion(JSON.stringify(envelope));
    return completion(readAnswer);
  };
  try {
    const replies = await handleMessage(flow, message, session, undefined, false, hooks);
    return { calls, replies, prompts, session, inspections };
  } finally {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.SARVAM_API_KEY; else process.env.SARVAM_API_KEY = originalKey;
  }
}

test("every AI Employee variant can run a Google Sheets operation from a link in the description", async () => {
  for (const type of AI_EMPLOYEE_TYPES) {
    const { calls } = await runTurn(type, "please log my order for 2 chairs", {
      nodeConfig: { context: "Track every order in " + SHEET_URL },
      envelope: {
        reply: "Noted, I have saved that.",
        memoryDelta: [],
        dataAction: null,
        bookingAction: null,
        googleSheetsAction: { action: "append_rows", spreadsheetId: SHEET_ID, sheetName: "Orders", values: [["2 chairs"]] },
      },
    });
    assert.equal(calls.length, 1, type + " did not reach the Google Sheets hook");
    assert.equal(calls[0].action, "append_rows", type);
    assert.equal(calls[0].spreadsheetId, SHEET_ID, type);
  }
});

test("every AI Employee variant finds the sheet link in the uploaded business PDF", async () => {
  for (const type of AI_EMPLOYEE_TYPES) {
    const { calls } = await runTurn(type, "is the hall available on 30 dec", {
      // Nothing in the description: the link exists only in the PDF knowledge.
      pdfChunks: ["Booking register for the venue: " + SHEET_URL],
      envelope: {
        reply: "Let me check.",
        memoryDelta: [],
        dataAction: null,
        bookingAction: null,
        googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings" },
      },
    });
    assert.equal(calls.length, 1, type + " did not reach the Google Sheets hook");
    assert.equal(calls[0].action, "read", type);
  }
});

test("an invented action name is mapped to the real schema instead of failing the turn", () => {
  assert.equal(canonicalSheetsAction("check_availability"), "read");
  assert.equal(canonicalSheetsAction("Check Availability"), "read");
  assert.equal(canonicalSheetsAction("check-availability"), "read");
  assert.equal(canonicalSheetsAction("book_slot"), "append_rows");
  assert.equal(canonicalSheetsAction("find"), "find_rows");
  assert.equal(canonicalSheetsAction("update_row"), "update_rows");
});

test("a supported action passes through unchanged", () => {
  for (const name of supportedSheetsActions) assert.equal(canonicalSheetsAction(name), name);
});

test("a destructive action the schema never defined is refused, not guessed at", () => {
  // Mapping an invented delete-shaped name onto delete_rows would turn a planner
  // slip into data loss, so these stay rejected on purpose.
  for (const name of ["cancel_booking", "delete_everything", "remove_row", "drop_table", "truncate", "clear_sheet", "", null, undefined]) {
    assert.equal(canonicalSheetsAction(name), "", String(name) + " must not be mapped");
  }
});

test("a sheet link is discovered in the description and in the PDF alike", () => {
  const fromDescription = findSpreadsheetReferences([{ config: { context: "Use " + SHEET_URL } }], [], [], [], []);
  const fromPdf = findSpreadsheetReferences([], [], [], [], ["register: " + SHEET_URL]);
  const expected = "https://docs.google.com/spreadsheets/d/" + SHEET_ID + "/edit";
  assert.deepEqual(fromDescription, [expected]);
  assert.deepEqual(fromPdf, [expected]);
});

// The planner is asked for {"action": {...}} where the inner object needs its own
// "action" field. Production showed it filling the outer key and leaving the inner
// name empty, so the turn failed with an action that said plainly what it wanted.

test("an action object with no name at all is read from its shape", () => {
  // The exact shape that failed in production: a locator, and nothing naming it.
  assert.equal(resolveSheetsActionName({ spreadsheetId: "abc", sheetName: "Bookings" }), "read");
  assert.equal(resolveSheetsActionName({ spreadsheetId: "abc", sheetName: "Bookings", range: "'Bookings'!A:C" }), "read");
  assert.equal(resolveSheetsActionName({ spreadsheetUrl: "https://docs.google.com/spreadsheets/d/abc/edit" }), "read");
  assert.equal(resolveSheetsActionName({ values: [["30/12/2026", "10:00", "13:00"]] }), "append_rows");
  assert.equal(resolveSheetsActionName({ matchColumn: "Date", matchValue: "30/12/2026" }), "find_rows");
  assert.equal(resolveSheetsActionName({ matchColumn: "Date", matchValue: "30/12/2026", values: { "End Time": "14:00" } }), "update_rows");
});

test("the name is taken from whichever key the planner used for it", () => {
  assert.equal(resolveSheetsActionName({ action: "read", sheetName: "Bookings" }), "read");
  assert.equal(resolveSheetsActionName({ type: "append_rows", values: [["x"]] }), "append_rows");
  assert.equal(resolveSheetsActionName({ name: "find_rows", matchColumn: "Date" }), "find_rows");
  assert.equal(resolveSheetsActionName({ operation: "check_availability", sheetName: "Bookings" }), "read");
});

test("an explicit name beats what the shape would have suggested", () => {
  // values[][] alone reads as an append; a stated find_rows must still win.
  assert.equal(resolveSheetsActionName({ action: "find_rows", values: [["x"]], matchColumn: "Date" }), "find_rows");
});

test("an unnamed action that cannot be read safely stays a failure", () => {
  // rowNumber is the delete_row shape. Inferring a delete from an unnamed object
  // would turn a planner slip into data loss, so it is left to fail.
  assert.equal(resolveSheetsActionName({ rowNumber: 5 }), "");
  assert.equal(resolveSheetsActionName({}), "");
  assert.equal(resolveSheetsActionName({ newSheetName: "Q1" }), "");
  assert.equal(resolveSheetsActionName(null), "");
  assert.equal(resolveSheetsActionName("read"), "");
});

test("a failed source lookup is reported, not mistaken for an unconfigured sheet", async () => {
  // A database outage used to collapse into an empty link list, which reads as
  // "the owner configured nothing" and sends the planner off to whole-Drive
  // discovery -- acting on a spreadsheet the owner never chose.
  const { calls, replies } = await runTurn("ai_employee_sarvam", "is the hall free on 30 dec", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sourcesThrow: true,
    envelope: {
      reply: "Let me check.",
      memoryDelta: [],
      dataAction: null,
      bookingAction: null,
      googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings" },
    },
  });
  assert.equal(calls.length, 0, "no sheet should be touched when the lookup failed");
  assert.match(replies.join(" "), /could not be looked up/i);
});

test("a read answers the customer in words, never as raw sheet JSON", async () => {
  // A customer asked "check avabilty on 30th dec 2pm to 4pm" in production and was
  // handed the sheet's JSON back. Nothing read from a sheet should reach a customer
  // in that form, whatever they typed.
  const { calls, replies } = await runTurn("ai_employee_sarvam", "check avabilty on 30th dec 2pm to 4pm", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    readAnswer: "30 December is open from 2pm to 4pm. Shall I book it?",
    envelope: {
      reply: "Let me check.",
      memoryDelta: [],
      dataAction: null,
      bookingAction: null,
      googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings" },
    },
  });
  assert.equal(calls.length, 1);
  const reply = replies.join(" ");
  assert.match(reply, /30 December is open/);
  assert.equal(/"values"|"range"|\[\s*\[/.test(reply), false, "raw sheet JSON must never reach the customer");
});

test("a booking register is recognised from its headers, not from the customer's spelling", async () => {
  const { prompts } = await runTurn("ai_employee_sarvam", "check avabilty on 30th dec 2pm to 4pm", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    envelope: {
      reply: "Let me check.",
      memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings" },
    },
  });
  // The hook returns Date / Start Time / End Time headers, so the booking rules
  // must be in the prompt even though "avabilty" matches no keyword anywhere.
  const readPrompt = JSON.stringify(prompts[1]);
  assert.match(readPrompt, /booking register/);
  assert.match(readPrompt, /existingStart < requestedEnd/);
});

test("a sheet that is not a booking register gets the plain summary rules", async () => {
  const { prompts } = await runTurn("ai_employee_sarvam", "what orders are in the sheet", {
    nodeConfig: { context: "Orders live in " + SHEET_URL },
    sheetValues: [["Order ID", "Customer", "Item", "Qty"], ["A-1", "Meera", "Chairs", "2"]],
    envelope: {
      reply: "One moment.",
      memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Orders" },
    },
  });
  const readPrompt = JSON.stringify(prompts[1]);
  assert.equal(/booking register/.test(readPrompt), false, "no booking rules for a sheet without date and time columns");
  assert.match(readPrompt, /Summarise only what answers the question/);
});

// The employee append wanted rows of cells; the Sheets flow blocks next door take
// a mapping of column header to value and reject arrays outright. A planner sees
// the blocks' shape in the owner's own flow, so it sends the mapping -- and the
// booking failed with "Provide rows to append." on the turn after the customer
// said yes.

const BOOKING_COLUMNS = ["Date", "Start Time", "End Time"];

test("a booking sent as a header mapping is ordered against the real columns", () => {
  const mapping = { "Date": "30/12/2026", "Start Time": "14:00", "End Time": "16:00" };
  assert.equal(appendRowsFrom(mapping, null), null, "a mapping must ask for the headers first");
  assert.deepEqual(appendRowsFrom(mapping, BOOKING_COLUMNS), [["30/12/2026", "14:00", "16:00"]]);
});

test("header matching ignores casing and stray spacing", () => {
  const mapping = { "date": "30/12/2026", "START TIME": "14:00", " End Time ": "16:00" };
  assert.deepEqual(appendRowsFrom(mapping, BOOKING_COLUMNS), [["30/12/2026", "14:00", "16:00"]]);
});

test("a column the mapping never mentions is left empty, not shifted", () => {
  // Writing by position would put the end time under Start Time here.
  const mapping = { "Date": "30/12/2026", "End Time": "16:00" };
  assert.deepEqual(appendRowsFrom(mapping, BOOKING_COLUMNS), [["30/12/2026", "", "16:00"]]);
});

test("rows of cells still pass through untouched", () => {
  assert.deepEqual(appendRowsFrom([["30/12/2026", "14:00", "16:00"]], null), [["30/12/2026", "14:00", "16:00"]]);
  // A single flat row is a row, not a list of rows.
  assert.deepEqual(appendRowsFrom(["30/12/2026", "14:00", "16:00"], null), [["30/12/2026", "14:00", "16:00"]]);
});

test("several bookings at once are each ordered", () => {
  const rows = appendRowsFrom([
    { "Date": "30/12/2026", "Start Time": "14:00", "End Time": "16:00" },
    { "Date": "31/12/2026", "Start Time": "10:00", "End Time": "12:00" },
  ], BOOKING_COLUMNS);
  assert.deepEqual(rows, [["30/12/2026", "14:00", "16:00"], ["31/12/2026", "10:00", "12:00"]]);
});

test("nothing to append is still a failure, and a headerless sheet says so", () => {
  assert.throws(() => appendRowsFrom(undefined, null), /Provide rows to append/);
  assert.throws(() => appendRowsFrom([], null), /Provide rows to append/);
  assert.throws(() => appendRowsFrom({}, null), /Provide rows to append/);
  assert.throws(() => appendRowsFrom({ Date: "30/12/2026" }, []), /column headers in the first row/);
  // Headers the sheet does not have would order into a row of blanks. Appending
  // that reports success while recording nothing, so it has to fail instead.
  assert.throws(() => appendRowsFrom({ Day: "30/12/2026", From: "14:00" }, BOOKING_COLUMNS), /match this sheet's columns/);
});

test("an unnamed action carrying values is a write, whatever shape they came in", () => {
  assert.equal(resolveSheetsActionName({ values: { Date: "30/12/2026" }, sheetName: "Bookings" }), "append_rows");
  assert.equal(resolveSheetsActionName({ fields: { Date: "30/12/2026" }, sheetName: "Bookings" }), "append_rows");
  // A match column still means find or update, not append.
  assert.equal(resolveSheetsActionName({ matchColumn: "Date", matchValue: "30/12/2026" }), "find_rows");
});

// The planner is told to check for an existing booking before appending one, so a
// booking turn runs find_rows first. That check threw "Match column was not
// found." and took the whole booking down with it.

test("a lookup that cannot match answers with no matches instead of failing", () => {
  const out = matchColumnOutcome(BOOKING_COLUMNS, "Booking Date", "find_rows");
  assert.deepEqual(out.result.matches, []);
  assert.equal(out.result.count, 0);
  // The reply still carries why, so the planner can correct itself next turn.
  assert.equal(out.result.unmatchedColumn, "Booking Date");
  assert.deepEqual(out.result.availableColumns, BOOKING_COLUMNS);
});

test("a missing match column is a lookup with nothing to match on, not an error", () => {
  assert.deepEqual(matchColumnOutcome(BOOKING_COLUMNS, undefined, "find_rows").result.matches, []);
  assert.deepEqual(matchColumnOutcome(BOOKING_COLUMNS, "", "find_rows").result.matches, []);
});

test("changing rows you could not identify still refuses, and names the columns", () => {
  for (const name of ["update_rows", "delete_rows"]) {
    assert.throws(() => matchColumnOutcome(BOOKING_COLUMNS, "Booking Date", name), /is not one of this sheet's columns: Date, Start Time, End Time/, name);
    assert.throws(() => matchColumnOutcome(BOOKING_COLUMNS, undefined, name), /is not one of this sheet's columns/, name);
  }
});

test("the column is found despite casing and stray spacing", () => {
  assert.equal(matchColumnOutcome(BOOKING_COLUMNS, "date", "find_rows").index, 0);
  assert.equal(matchColumnOutcome(BOOKING_COLUMNS, "  START TIME ", "find_rows").index, 1);
  assert.equal(matchColumnOutcome([" Date ", "Start Time"], "Date", "update_rows").index, 0);
});

// "values" is this path's name for the row data and "fields" is what the Sheets
// flow blocks call it. A planner writing a booking reaches just as readily for
// "row" or "record", and the append then found nothing to write.

test("the row data is found under whichever key the planner used", () => {
  const booking = { Date: "30/12/2026", "Start Time": "14:00", "End Time": "16:00" };
  for (const key of ["values", "fields", "row", "record", "data"]) {
    assert.deepEqual(appendPayloadFrom({ sheetName: "Bookings", [key]: booking }), booking, key);
  }
  assert.deepEqual(appendPayloadFrom({ rows: [booking] }), [booking]);
  assert.deepEqual(appendPayloadFrom({ values: [["a"]] }), [["a"]]);
});

test("values wins when more than one key carries data", () => {
  assert.deepEqual(appendPayloadFrom({ values: [["kept"]], row: { Date: "ignored" } }), [["kept"]]);
});

test("an action carrying no data at all still finds nothing", () => {
  assert.equal(appendPayloadFrom({ spreadsheetId: "abc", sheetName: "Bookings" }), undefined);
  assert.equal(appendPayloadFrom({}), undefined);
  assert.equal(appendPayloadFrom(null), undefined);
});

test("a booking under an alternate key still orders against the real columns", () => {
  const action = { sheetName: "Bookings", row: { "Date": "30/12/2026", "Start Time": "14:00", "End Time": "16:00" } };
  assert.deepEqual(appendRowsFrom(appendPayloadFrom(action), BOOKING_COLUMNS), [["30/12/2026", "14:00", "16:00"]]);
});

// The planner's shape is now enforced by the decoder instead of requested in
// prose, and what still comes back wrong is handed its own reason to correct.

test("the plan schema is strict-mode legal", () => {
  // Strict JSON Schema requires every property listed in required, and no
  // additional properties, at each object level. A schema that breaks this is
  // rejected by the provider at request time, not at parse time.
  const check = (node, path) => {
    if (!node || node.type === undefined) return;
    const types = [].concat(node.type);
    if (types.includes("object")) {
      assert.equal(node.additionalProperties, false, path + " must forbid extra properties");
      assert.deepEqual([...(node.required || [])].sort(), Object.keys(node.properties || {}).sort(), path + " must require every property");
      for (const [key, child] of Object.entries(node.properties || {})) check(child, path + "." + key);
    }
    if (types.includes("array") && node.items) check(node.items, path + "[]");
  };
  check(SHEETS_PLAN_SCHEMA, "root");
});

test("the operation is named without nesting the same word twice", () => {
  // "action.action" was the collision that produced an unnamed action in
  // production. The schema calls it "name".
  assert.ok(SHEETS_PLAN_SCHEMA.properties.action.properties.name);
  assert.equal(SHEETS_PLAN_SCHEMA.properties.action.properties.action, undefined);
  assert.deepEqual([...SHEETS_PLAN_SCHEMA.properties.action.properties.name.enum].sort(), [...supportedSheetsActions].sort());
});

test("a usable plan passes and becomes the action the executor takes", () => {
  const plan = { reply: "Booked.", action: {
    name: "append_rows", spreadsheetId: "abc", sheetName: "Bookings", range: null, matchColumn: null, matchValue: null,
    rows: [[{ column: "Date", value: "30/12/2026" }, { column: "Start Time", value: "14:00" }, { column: "End Time", value: "16:00" }]],
  } };
  assert.equal(sheetsPlanProblem(plan), "");
  const action = sheetsActionFromPlan(plan.action);
  assert.equal(action.action, "append_rows");
  assert.equal(action.spreadsheetId, "abc");
  // Pairs become the header mapping appendRowsFrom orders against real columns.
  assert.deepEqual(action.values, [{ "Date": "30/12/2026", "Start Time": "14:00", "End Time": "16:00" }]);
  assert.deepEqual(appendRowsFrom(action.values, BOOKING_COLUMNS), [["30/12/2026", "14:00", "16:00"]]);
});

test("a decision not to touch the sheet is a valid plan", () => {
  assert.equal(sheetsPlanProblem({ reply: "Hello!", action: null }), "");
});

test("an unusable plan is rejected with a reason the model can act on", () => {
  const problems = [
    [{ reply: "x", action: { name: "frobnicate", spreadsheetId: "abc", sheetName: "B" } }, /not an operation/],
    [{ reply: "x", action: { name: "append_rows", spreadsheetId: "abc", sheetName: "B", rows: [] } }, /action\.rows/],
    [{ reply: "x", action: { name: "read", sheetName: "B" } }, /action\.spreadsheetId/],
    [{ reply: "x", action: { name: "update_rows", spreadsheetId: "abc", sheetName: "B" } }, /action\.matchColumn/],
    ["not an object", /must be a JSON object/],
  ];
  for (const [plan, expected] of problems) {
    const problem = sheetsPlanProblem(plan);
    assert.notEqual(problem, "", JSON.stringify(plan));
    assert.match(problem, expected);
  }
});

test("an action with no name is resolved from its shape, not bounced", () => {
  // A stated-but-wrong name earns a retry; an absent one usually says plainly
  // what was meant, and resolving it costs no round trip.
  const plan = { reply: "x", action: { spreadsheetId: "abc", sheetName: "Bookings" } };
  assert.equal(sheetsPlanProblem(plan), "");
  assert.equal(sheetsActionFromPlan(plan.action).action, "read");
});

test("a plan still using the old nested name is accepted rather than wasting a retry", () => {
  // The lenient resolution stays underneath the schema: a planner that ignores
  // the new field name is understood, not bounced.
  const plan = { reply: "x", action: { action: "read", spreadsheetId: "abc", sheetName: "Bookings" } };
  assert.equal(sheetsPlanProblem(plan), "");
  assert.equal(sheetsActionFromPlan(plan.action).action, "read");
});

test("the read step never tells the customer it cannot make bookings", async () => {
  // Phrased as a capability limit, the old rule came back out of the model as
  // one: "I can't create the booking from here, I can only check availability."
  const { prompts } = await runTurn("ai_employee_sarvam", "book 31 dec 2pm to 4pm", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    envelope: {
      reply: "Let me check.",
      memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings" },
    },
  });
  const readPrompt = JSON.stringify(prompts[1]);
  assert.match(readPrompt, /Never tell the customer that you are unable to make bookings/);
  assert.match(readPrompt, /offer to book it/);
  // The phrasing that leaked must not come back.
  assert.equal(/Do not create or change a booking here/.test(readPrompt), false);
});

// The employee envelope failed to parse twice in production and the diagnostic
// recorded only that it had. A reply wrapped in anything other than pure JSON
// is the ordinary case, not an exceptional one.

test("the envelope survives whatever the model wraps it in", () => {
  const expected = { reply: "Booked.", googleSheetsAction: null };
  const fence = String.fromCharCode(96, 96, 96);
  for (const [label, text] of [
    ["clean", '{"reply":"Booked.","googleSheetsAction":null}'],
    ["fenced", fence + 'json\n{"reply":"Booked.","googleSheetsAction":null}\n' + fence],
    ["prose before", 'Sure, here you go:\n{"reply":"Booked.","googleSheetsAction":null}'],
    ["prose after", '{"reply":"Booked.","googleSheetsAction":null}\nLet me know if that helps!'],
    ["both", 'Okay!\n' + fence + '\n{"reply":"Booked.","googleSheetsAction":null}\n' + fence + '\nAnything else?'],
  ]) {
    assert.deepEqual(parseModelJson(text), expected, label);
  }
});

test("a reply with no object in it still fails", () => {
  // Salvaging must not turn genuinely unusable output into a silent success.
  assert.throws(() => parseModelJson("I cannot help with that."));
  assert.throws(() => parseModelJson(""));
  assert.throws(() => parseModelJson('{"reply": "truncated mid'));
});

test("a write confirms what was recorded, not that an integration ran", async () => {
  // "Done. Google Sheets operation completed." is a sentence about the
  // integration, said to someone who just booked a hall.
  const { replies } = await runTurn("ai_employee_sarvam", "yes please book it", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    envelope: {
      reply: "Booking that now.",
      memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: {
        action: "append_rows", spreadsheetId: SHEET_ID, sheetName: "Bookings",
        values: { "Date": "30/12/2026", "Start Time": "14:00", "End Time": "16:00" },
      },
    },
  });
  const reply = replies.join(" ");
  assert.match(reply, /Date 30\/12\/2026/);
  assert.match(reply, /Start Time 14:00/);
  assert.match(reply, /End Time 16:00/);
  assert.equal(/Google Sheets operation completed/.test(reply), false);
});

// A customer was told 4pm-6pm was free while a second booking sat unread in the
// register, and then told the register had been checked. "check for 4pm-6pm" and
// "check again" match none of the keywords that reach the sheet, so whether to
// re-read came down to the model's memory of its own previous reply.

test("a register read is remembered on the session", async () => {
  const { session } = await runTurn("ai_employee_sarvam", "is 30 dec free", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    envelope: {
      reply: "Checking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings" },
    },
  });
  assert.equal(session.aiEmployeeSheetRegisterTouched, true);
});

test("a follow-up with no keywords still reaches the register once it is in play", async () => {
  // The model answers without asking for a sheet action, exactly as it did in
  // production. The turn must reach the sheet anyway.
  const { calls } = await runTurn("ai_employee_sarvam", "check for 4pm-6pm", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sessionExtra: { aiEmployeeSheetRegisterTouched: true },
    envelope: {
      reply: "That slot is free.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: null,
    },
  });
  assert.equal(calls.length, 1, "a register conversation must re-read rather than answer from memory");
});

test("an employee with no sheet configured never calls Google", () => {
  // The keyword list is gone, so the thing that decides whether a turn reaches a
  // spreadsheet is whether the owner configured one. With none, nothing is
  // looked up however the message is worded.
  return runTurn("ai_employee_sarvam", "please cancel the booking under Kabir", {
    nodeConfig: { context: "A support assistant with no spreadsheet." },
    envelope: {
      reply: "Sure.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: null,
    },
  }).then(({ calls, inspections }) => {
    assert.equal(calls.length, 0);
    assert.equal(inspections.length, 0);
  });
});

test("a cancellation reaches the sheet even though no keyword list would have let it", async () => {
  // "cancel" was never in the list, and "booking" never matched the word "book".
  // This turn used to be told its booking showed Cancelled while the register
  // still said Confirmed.
  const { calls } = await runTurn("ai_employee_sarvam", "please cancel the booking under Kabir", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    envelope: {
      reply: "One moment.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: null,
    },
    plannerPlan: { reply: "Cancelling.", action: {
      name: "update_rows", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: null,
      matchColumn: "Name", matchValue: "Kabir", rows: [[{ column: "Status", value: "Cancelled" }]],
      requestedDate: null, requestedStart: null, requestedEnd: null,
    } },
  });
  assert.equal(calls.length, 1, "the cancellation must reach the sheet");
  assert.equal(calls[0].action, "update_rows");
  assert.deepEqual(calls[0].values, { Status: "Cancelled" });
});

// A customer was told "your booking is saved" on a turn that wrote nothing. The
// register never held the row, nothing failed, and nothing was logged.




test("a real write is still confirmed normally", async () => {
  const { calls, replies } = await runTurn("ai_employee_sarvam", "yes book it", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    envelope: {
      reply: "Booking that now.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "append_rows", spreadsheetId: SHEET_ID, sheetName: "Bookings",
        values: { "Date": "31/12/2026", "Start Time": "13:00", "End Time": "15:00" } },
    },
  });
  assert.equal(calls.length, 1);
  assert.match(replies.join(" "), /that is recorded/i);
});

// "yeas" is how a customer accepts an offer. The planner's example of a
// confirmation was "book it", so a bare yes was read as nothing to do and the
// booking was confirmed back to the customer without ever being written.

test("reading a booking register marks the next turn as answering an offer", async () => {
  const { session } = await runTurn("ai_employee_sarvam", "is 31 dec free at 1pm", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    envelope: {
      reply: "Checking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings" },
    },
  });
  assert.equal(session.aiEmployeeBookingOffered, true);
});

test("a reply that is only a yes is told outright to append", async () => {
  const { prompts } = await runTurn("ai_employee_sarvam", "yeas", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sessionExtra: { aiEmployeeSheetRegisterTouched: true, aiEmployeeBookingOffered: true },
    envelope: {
      reply: "Saving that.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: null,
    },
    plannerPlan: { reply: "Booked.", action: { name: "append_rows", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: null, matchColumn: null, matchValue: null, rows: [[{ column: "Date", value: "31/12/2026" }]] } },
  });
  const plannerPrompt = JSON.stringify(prompts.find((p) => /data and operations brain/.test(JSON.stringify(p.messages))));
  assert.match(plannerPrompt, /PREVIOUS TURN READ THE REGISTER/);
  // Handing over the asked-for details is how people accept.
  assert.match(plannerPrompt, /hands over the details that were asked for/);
  assert.match(plannerPrompt, /append the booking NOW/);
  // The same directive must say what a new request is, or an "ok" that asks for
  // something else gets read as an acceptance.
  assert.match(plannerPrompt, /NOT an acceptance when the reply asks/);
});

test("a sheet with no booking columns does not arm the offer", async () => {
  const { session } = await runTurn("ai_employee_sarvam", "what orders are there", {
    nodeConfig: { context: "Orders live in " + SHEET_URL },
    sheetValues: [["Order ID", "Customer", "Item"], ["A-1", "Meera", "Chairs"]],
    envelope: {
      reply: "Checking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Orders" },
    },
  });
  assert.notEqual(session.aiEmployeeBookingOffered, true);
});

test("a successful write disarms the offer so a second yes writes nothing", async () => {
  const { session } = await runTurn("ai_employee_sarvam", "yes", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sessionExtra: { aiEmployeeBookingOffered: true },
    envelope: {
      reply: "Saving.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "append_rows", spreadsheetId: SHEET_ID, sheetName: "Bookings",
        values: { "Date": "31/12/2026", "Start Time": "13:00", "End Time": "15:00" } },
    },
  });
  assert.equal(session.aiEmployeeBookingOffered, false);
});

// "Let me check that for you now." Then "I'm pulling it up right now." Then
// "will confirm in just a moment." Three turns, and the register was never read
// on any of them. A promise to look something up is not a lookup.



test("a turn the planner asks nothing for still reads the register", async () => {
  // The planner asks for nothing and the model promises a check. The read that
  // the conversation has been working from runs instead.
  const { calls, replies } = await runTurn("ai_employee_sarvam", "did you check", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sessionExtra: {
      aiEmployeeSheetRegisterTouched: true,
      aiEmployeeLastSheetRead: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings" },
    },
    readAnswer: "30 December has a booking from 2pm to 4pm.",
    envelope: {
      reply: "Yes, I'm pulling it up right now, one moment!",
      memoryDelta: [], dataAction: null, bookingAction: null, googleSheetsAction: null,
    },
    plannerPlan: { reply: "Let me check that for you now.", action: null },
  });
  assert.equal(calls.length, 1, "the register must actually be read");
  assert.equal(calls[0].sheetName, "Bookings");
  assert.match(replies.join(" "), /30 December has a booking/);
  assert.equal(/pulling it up/i.test(replies.join(" ")), false);
});

test("a read is remembered so a later stall has something to run", async () => {
  const { session } = await runTurn("ai_employee_sarvam", "is 30 dec free", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    envelope: {
      reply: "Checking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings" },
    },
  });
  assert.deepEqual(session.aiEmployeeLastSheetRead, { action: "read", spreadsheetId: SHEET_ID, spreadsheetUrl: undefined, sheetName: "Bookings" });
});

test("a new request that opens with ok is not treated as accepting an offer", async () => {
  const { prompts } = await runTurn("ai_employee_sarvam", "ok do one thing check for 3pm to 5pm", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sessionExtra: { aiEmployeeSheetRegisterTouched: true, aiEmployeeBookingOffered: true },
    envelope: {
      reply: "Let me check.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: null,
    },
    plannerPlan: { reply: "Checking.", action: { name: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: null, matchColumn: null, matchValue: null, rows: null } },
  });
  const plannerPrompt = JSON.stringify(prompts.find((p) => /data and operations brain/.test(JSON.stringify(p.messages))));
  assert.match(plannerPrompt, /NOT an acceptance when the reply asks for a different date or time/);
  assert.match(plannerPrompt, /opens with a word like ok or sure/);
});

// Marking a booking Cancelled is an update, and update_rows takes one mapping of
// column to value -- the executor rejects an array outright. Every cancellation
// failed on that before it ever reached the sheet.

test("a cancellation builds the mapping update_rows actually takes", () => {
  const action = sheetsActionFromPlan({
    name: "update_rows", spreadsheetId: "abc", sheetName: "Bookings",
    matchColumn: "Name", matchValue: "Rohan", range: null,
    rows: [[{ column: "Status", value: "Cancelled" }]],
  });
  assert.equal(action.action, "update_rows");
  assert.equal(action.matchColumn, "Name");
  assert.equal(action.matchValue, "Rohan");
  assert.deepEqual(action.values, { Status: "Cancelled" });
  // This is the check executeEmployeeAction makes before touching the sheet.
  assert.equal(Array.isArray(action.values), false);
  assert.equal(action.values && typeof action.values === "object", true);
});

test("an update naming several columns merges them into one mapping", () => {
  const action = sheetsActionFromPlan({
    name: "update_rows", spreadsheetId: "abc", sheetName: "Bookings",
    matchColumn: "Name", matchValue: "Rohan", range: null,
    rows: [[{ column: "Status", value: "Cancelled" }, { column: "End Time", value: "18:00" }]],
  });
  assert.deepEqual(action.values, { Status: "Cancelled", "End Time": "18:00" });
});

test("an append still builds rows, not a mapping", () => {
  const action = sheetsActionFromPlan({
    name: "append_rows", spreadsheetId: "abc", sheetName: "Bookings", range: null,
    matchColumn: null, matchValue: null,
    rows: [[{ column: "Name", value: "Rohan" }, { column: "Date", value: "31/12/2026" }]],
  });
  assert.deepEqual(action.values, [{ Name: "Rohan", Date: "31/12/2026" }]);
  assert.deepEqual(appendRowsFrom(action.values, ["Name", "Event Name", "Date"]), [["Rohan", "", "31/12/2026"]]);
});

test("a conversation inspects the spreadsheet once, not on every turn", async () => {
  // Columns do not change between two messages, and re-reading them cost a
  // metadata call plus a header read per worksheet on top of the real read.
  const first = await runTurn("ai_employee_sarvam", "is 30 dec free", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    envelope: {
      reply: "Checking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "auto" },
    },
  });
  assert.equal(first.inspections.length, 1, "the first turn has to look");
  assert.ok(first.session.aiEmployeeSheetInspection, "and remember what it found");

  const second = await runTurn("ai_employee_sarvam", "what about 8pm", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sessionExtra: {
      aiEmployeeSheetRegisterTouched: true,
      aiEmployeeSheetInspection: first.session.aiEmployeeSheetInspection,
    },
    envelope: {
      reply: "Checking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "auto" },
    },
  });
  assert.equal(second.inspections.length, 0, "the second turn already knows the columns");
  assert.equal(second.calls.length, 1, "but still reads the rows, which do change");
});

// The model extracts the hours a customer asked for. Whether those hours are
// free is worked out in code and handed to it settled, because it read a 16:00
// start as "ending at 4 PM" and sold a slot that was already taken.

test("the answer step is handed a verdict, not asked to reach one", async () => {
  const { prompts } = await runTurn("ai_employee_sarvam", "is 31 dec 4pm to 7pm free", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sheetValues: [
      ["Name", "Event Name", "Date", "Start Time", "End Time", "Status"],
      ["Murgi", "Party", "31/12/2026", "16:00", "19:00", "Confirmed"],
    ],
    envelope: {
      reply: "Checking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "auto" },
    },
    plannerPlan: { reply: "Checking.", action: {
      name: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: null,
      matchColumn: null, matchValue: null, rows: null,
      requestedDate: "31/12/2026", requestedStart: "4pm", requestedEnd: "7pm",
    } },
  });
  const readPrompt = JSON.stringify(prompts[prompts.length - 1]);
  assert.match(readPrompt, /ALREADY BEEN CHECKED/);
  // The figures are quoted, not described, so the model cannot rewrite them.
  assert.match(readPrompt, /THE SENTENCE: 31\/12\/2026, 16:00 to 19:00, is not available: Party 16:00 to 19:00/);
  assert.match(readPrompt, /EXACTLY as written/);
});

test("a free interval is settled the same way", async () => {
  const { prompts } = await runTurn("ai_employee_sarvam", "is 31 dec 8pm to 10pm free", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sheetValues: [
      ["Name", "Event Name", "Date", "Start Time", "End Time", "Status"],
      ["Murgi", "Party", "31/12/2026", "16:00", "19:00", "Confirmed"],
    ],
    envelope: {
      reply: "Checking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "auto" },
    },
    plannerPlan: { reply: "Checking.", action: {
      name: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: null,
      matchColumn: null, matchValue: null, rows: null,
      requestedDate: "31/12/2026", requestedStart: "20:00", requestedEnd: "22:00",
    } },
  });
  const readPrompt = JSON.stringify(prompts[prompts.length - 1]);
  assert.match(readPrompt, /THE SENTENCE: 31\/12\/2026, 20:00 to 22:00, is free\./);
  assert.match(readPrompt, /EXACTLY as written/);
});

test("with no hours to check, the rows are handed over as before", async () => {
  const { prompts } = await runTurn("ai_employee_sarvam", "what is booked on 31 dec", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    envelope: {
      reply: "Checking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings" },
    },
  });
  const readPrompt = JSON.stringify(prompts[prompts.length - 1]);
  assert.equal(/THE SENTENCE:/.test(readPrompt), false);
  assert.match(readPrompt, /ACTUAL GOOGLE SHEETS READ RESULT/);
});

test("the first turn of a conversation reads the register too", async () => {
  // There is no earlier read to repeat on turn one, and the planner answering
  // with nothing sent out "let me check the register" -- a promise, on the one
  // turn where the customer asks their actual question.
  const { calls, replies } = await runTurn("ai_employee_sarvam", "is 31 dec 4pm to 7pm free?", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    readAnswer: "31/12/2026, 16:00 to 19:00, is not available.",
    envelope: {
      reply: "Let me check the register for that date and time.",
      memoryDelta: [], dataAction: null, bookingAction: null, googleSheetsAction: null,
    },
    plannerPlan: { reply: "Checking.", action: null },
  });
  assert.equal(calls.length, 1, "the register must be read on the first turn as well");
  assert.equal(calls[0].sheetName, "Bookings");
  assert.equal(/Let me check the register/.test(replies.join(" ")), false, "the promise must not be what goes out");
});

test("a sheet that is not a booking register is not read on a hunch", async () => {
  const { calls } = await runTurn("ai_employee_sarvam", "hello there", {
    nodeConfig: { context: "Orders live in " + SHEET_URL },
    sheetValues: [["Order ID", "Customer", "Item"], ["A-1", "Meera", "Chairs"]],
    envelope: {
      reply: "Hi!", memoryDelta: [], dataAction: null, bookingAction: null, googleSheetsAction: null,
    },
    plannerPlan: { reply: "Nothing to do.", action: null },
  });
  assert.equal(calls.length, 0);
});

test("a lookup on a booking register is widened to read every row", async () => {
  // find_rows returns matches and a count, never the rows, so the arithmetic has
  // nothing to work from and the reply falls back to "let me check the register".
  // Availability needs every row for the date regardless.
  const { calls } = await runTurn("ai_employee_sarvam", "what about 12pm to 2pm that day?", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sessionExtra: { aiEmployeeSheetRegisterTouched: true },
    envelope: {
      reply: "Let me check.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: null,
    },
    plannerPlan: { reply: "Checking.", action: {
      name: "find_rows", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: null,
      matchColumn: "Date", matchValue: "31/12/2026", rows: null,
      requestedDate: "31/12/2026", requestedStart: "12:00", requestedEnd: "14:00",
    } },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "read", "a booking register is read whole");
});

test("a find_rows on an ordinary sheet is left as a find_rows", async () => {
  const { calls } = await runTurn("ai_employee_sarvam", "find Meera's order", {
    nodeConfig: { context: "Orders live in " + SHEET_URL },
    sheetValues: [["Order ID", "Customer", "Item"], ["A-1", "Meera", "Chairs"]],
    envelope: {
      reply: "Looking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: null,
    },
    plannerPlan: { reply: "Looking.", action: {
      name: "find_rows", spreadsheetId: SHEET_ID, sheetName: "Orders", range: null,
      matchColumn: "Customer", matchValue: "Meera", rows: null,
      requestedDate: null, requestedStart: null, requestedEnd: null,
    } },
  });
  assert.equal(calls[0].action, "find_rows");
});

test("a follow-up inherits the date it is following up on", async () => {
  // "what about 12pm to 2pm that day?" names no date. Without one the arithmetic
  // cannot run, and with no verdict to quote the reply promises a check instead.
  const { prompts } = await runTurn("ai_employee_sarvam", "what about 12pm to 2pm that day?", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sessionExtra: { aiEmployeeSheetRegisterTouched: true, aiEmployeeLastAskedDate: "31/12/2026" },
    sheetValues: [
      ["Name", "Event Name", "Date", "Start Time", "End Time", "Status"],
      ["Murgi", "Party", "31/12/2026", "16:00", "19:00", "Confirmed"],
    ],
    envelope: {
      reply: "Let me check.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: null,
    },
    plannerPlan: { reply: "Checking.", action: {
      name: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: null,
      matchColumn: null, matchValue: null, rows: null,
      requestedDate: null, requestedStart: "12:00", requestedEnd: "14:00",
    } },
  });
  const readPrompt = JSON.stringify(prompts[prompts.length - 1]);
  assert.match(readPrompt, /THE SENTENCE: 31\/12\/2026, 12:00 to 14:00, is free\./);
});

test("the date is remembered from the turn that named it", async () => {
  const { session } = await runTurn("ai_employee_sarvam", "is 31 dec 4pm to 7pm free?", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    sheetValues: [
      ["Name", "Event Name", "Date", "Start Time", "End Time", "Status"],
      ["Murgi", "Party", "31/12/2026", "16:00", "19:00", "Confirmed"],
    ],
    envelope: {
      reply: "Checking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "auto" },
    },
    plannerPlan: { reply: "Checking.", action: {
      name: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: null,
      matchColumn: null, matchValue: null, rows: null,
      requestedDate: "31/12/2026", requestedStart: "16:00", requestedEnd: "19:00",
    } },
  });
  assert.equal(session.aiEmployeeLastAskedDate, "31/12/2026");
});

test("the answer step is told the checking is already done", async () => {
  const { prompts } = await runTurn("ai_employee_sarvam", "is 31 dec free", {
    nodeConfig: { context: "Bookings live in " + SHEET_URL },
    envelope: {
      reply: "Checking.", memoryDelta: [], dataAction: null, bookingAction: null,
      googleSheetsAction: { action: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings" },
    },
  });
  const readPrompt = JSON.stringify(prompts[prompts.length - 1]);
  assert.match(readPrompt, /Never reply that you are about to check/);
  assert.match(readPrompt, /a customer told to wait is a customer who waits for nothing/);
});

// A pharmacy stock desk asked "what is the expiry date on that batch?", got the
// date back, and answered "Perfect, logging it now" -- while the register stayed
// exactly as it was. The planner had decided nothing on that turn, because only a
// booking-shaped register ever told it that the turn after a question is the turn
// that writes. These tests hold both halves of that: the write gets decided, and a
// turn that only read never claims it wrote.

const STOCK_ROWS = [
  ["Drug", "Strength", "Batch", "Quantity", "Expiry Date", "Supplier"],
  ["Amoxicillin", "500mg", "B-1142", "250", "2027-03-14", "Medline Distributors"],
];

/** One stock-register turn: no date/start/end columns, so nothing booking-shaped. */
const stockTurn = (message, extra = {}) => runTurn("ai_employee_pro", message, {
  nodeConfig: { context: "The stock register is " + SHEET_URL + ". A batch number identifies a row; if that batch is already in Stock, update its quantity instead of adding a second row." },
  sheetValues: STOCK_ROWS,
  envelope: {
    reply: "One moment.", memoryDelta: [], dataAction: null, bookingAction: null,
    googleSheetsAction: { action: "auto" },
  },
  plannerPlan: { reply: "Reading the register.", action: {
    name: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: null,
    matchColumn: null, matchValue: null, rows: null,
  } },
  ...extra,
});

const plannerPromptOf = (prompts) => JSON.stringify(prompts.find((p) => /data and operations brain/.test(JSON.stringify(p.messages || []))) || {});

test("a reply that asks for a missing value arms the next turn to write it", async () => {
  const { session } = await stockTurn("60 strips of Azithromycin 500mg came in, batch B-1244", {
    readAnswer: "Got it, one thing missing: what is the expiry date on batch B-1244?",
  });
  assert.equal(session.aiEmployeeSheetAskPending, true);
});

test("a reply that asks nothing leaves the next turn unarmed", async () => {
  const { session } = await stockTurn("how much Amoxicillin do we have", {
    readAnswer: "There are 250 of Amoxicillin 500mg on batch B-1142.",
  });
  assert.equal(session.aiEmployeeSheetAskPending, false);
});

test("the turn answering our own question is told to write the record now", async () => {
  const { prompts } = await stockTurn("9 August 2027", {
    sessionExtra: { aiEmployeeSheetAskPending: true },
  });
  const planner = plannerPromptOf(prompts);
  assert.match(planner, /THE PREVIOUS TURN ASKED THE CUSTOMER FOR A VALUE THE REGISTER NEEDED/);
  assert.match(planner, /even when it is bare/);
});

test("a turn nobody was asked anything on is not pushed into writing", async () => {
  const { prompts } = await stockTurn("what is expiring this month");
  assert.doesNotMatch(plannerPromptOf(prompts), /THE PREVIOUS TURN ASKED THE CUSTOMER FOR A VALUE/);
});

test("the planner is always told to update an identity the register already holds", async () => {
  const { prompts } = await stockTurn("40 more Amoxicillin 500mg, same batch B-1142");
  const planner = plannerPromptOf(prompts);
  assert.match(planner, /RECORD WRITE/);
  assert.match(planner, /update_rows/);
  assert.match(planner, /Never append a second row for an identity the register already holds/);
});

test("a successful write disarms the pending question", async () => {
  const { session, calls } = await stockTurn("expiry is 09/08/2027", {
    sessionExtra: { aiEmployeeSheetAskPending: true },
    plannerPlan: { reply: "Writing it.", action: {
      name: "append_rows", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: null,
      matchColumn: null, matchValue: null,
      rows: [[{ column: "Drug", value: "Azithromycin" }, { column: "Batch", value: "B-1244" }]],
    } },
  });
  assert.equal(calls[0].action, "append_rows");
  assert.equal(session.aiEmployeeSheetAskPending, false);
});

test("a turn that only read the register is forbidden from saying it wrote one", async () => {
  const { prompts } = await stockTurn("60 strips of Azithromycin came in, batch B-1244");
  const readPrompt = JSON.stringify(prompts[prompts.length - 1]);
  assert.match(readPrompt, /only read the register and wrote nothing to it/);
  assert.match(readPrompt, /Never say or imply that anything has been logged, added, saved, recorded or updated/);
});

// "The register I can see only lists drug, strength, form, batch and quantity,
// there are no expiry dates in it" -- said on production about a worksheet whose
// sixth column is Expiry Date. The planner had asked for a five-column range, and
// the employee reasoned from what it was handed to what the owner must not have.

const { narrowsTheSheet } = require("../engine");

test("a column-limited range counts as narrowing the worksheet", () => {
  for (const range of ["Stock!A:E", "'Stock'!A1:E13", "A:I", "A2:ZZ50", "B:ZZ", "Sheet1!C3:F9"]) {
    assert.equal(narrowsTheSheet(range), true, range + " should be widened");
  }
});

test("a whole-worksheet range and an absent range are left alone", () => {
  for (const range of ["A:ZZ", "a:zz", "'Stock'!A:ZZ", "Stock!A:ZZ", "", null, undefined]) {
    assert.equal(narrowsTheSheet(range), false, String(range) + " should pass through");
  }
});

test("a read the planner limited to five columns is widened to the whole worksheet", async () => {
  const { calls } = await stockTurn("what is expiring in the next 30 days", {
    plannerPlan: { reply: "Checking.", action: {
      name: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: "Bookings!A:E",
      matchColumn: null, matchValue: null, rows: null,
    } },
  });
  assert.equal(calls[0].action, "read");
  assert.equal(calls[0].range, undefined, "the five-column range must not reach the sheet");
});

test("a whole-worksheet range the planner asked for is passed through untouched", async () => {
  const { calls } = await stockTurn("what is expiring in the next 30 days", {
    plannerPlan: { reply: "Checking.", action: {
      name: "read", spreadsheetId: SHEET_ID, sheetName: "Bookings", range: "'Bookings'!A:ZZ",
      matchColumn: null, matchValue: null, rows: null,
    } },
  });
  assert.equal(calls[0].range, "'Bookings'!A:ZZ");
});

test("the answer step is forbidden from deciding the register lacks a column", async () => {
  const { prompts } = await stockTurn("what is expiring in the next 30 days");
  const readPrompt = JSON.stringify(prompts[prompts.length - 1]);
  assert.match(readPrompt, /These rows are one worksheet of the owner's spreadsheet/);
  assert.match(readPrompt, /Never tell the customer that the register does not hold a kind of information/);
});

// 19 January is 28 days from 22 December, and the employee called it "just
// outside the 30-day window". expiring_soon compares the dates in code, but the
// planner was never shown it: the action was missing from the prompt's supported
// list and its three fields were missing from the schema, so it could not be
// asked for. The employee read the sheet and counted the days by hand.

test("the planner is shown expiring_soon among the actions it may choose", async () => {
  const { prompts } = await stockTurn("what is expiring this month");
  const planner = plannerPromptOf(prompts);
  assert.match(planner, /Supported actions:[^\\"]*expiring_soon/);
  assert.match(planner, /DATE WINDOW QUESTIONS/);
  assert.match(planner, /never which date falls inside the window/);
});

test("the plan schema can express an expiring_soon action", () => {
  const action = SHEETS_PLAN_SCHEMA.properties.action;
  for (const field of ["dateColumn", "nameColumn", "daysAhead"]) {
    assert.ok(action.properties[field], field + " missing from the schema");
    assert.ok(action.required.includes(field), field + " missing from required");
  }
  assert.deepEqual(action.properties.daysAhead.type, ["number", "null"]);
});

test("expiring_soon fields survive the trip from plan to executor", () => {
  const built = sheetsActionFromPlan({
    name: "expiring_soon", spreadsheetId: SHEET_ID, sheetName: "Expiry",
    dateColumn: "Expiry Date", nameColumn: "Drug", daysAhead: 30,
    range: null, matchColumn: null, matchValue: null, rows: null,
  });
  assert.equal(built.action, "expiring_soon");
  assert.equal(built.dateColumn, "Expiry Date");
  assert.equal(built.nameColumn, "Drug");
  assert.equal(built.daysAhead, 30);
});

test("an expiring_soon turn reaches the sheet with its columns and window", async () => {
  const { calls } = await stockTurn("what is expiring in the next 30 days", {
    plannerPlan: { reply: "Checking the dates.", action: {
      name: "expiring_soon", spreadsheetId: SHEET_ID, sheetName: "Bookings",
      dateColumn: "Expiry Date", nameColumn: "Drug", daysAhead: 30,
      range: null, matchColumn: null, matchValue: null, rows: null,
    } },
  });
  assert.equal(calls[0].action, "expiring_soon");
  assert.equal(calls[0].dateColumn, "Expiry Date");
  assert.equal(calls[0].daysAhead, 30);
});

test("the answer step is told the days are already counted", async () => {
  const { prompts } = await stockTurn("what is expiring in the next 30 days", {
    plannerPlan: { reply: "Checking the dates.", action: {
      name: "expiring_soon", spreadsheetId: SHEET_ID, sheetName: "Bookings",
      dateColumn: "Expiry Date", nameColumn: "Drug", daysAhead: 30,
      range: null, matchColumn: null, matchValue: null, rows: null,
    } },
  });
  const readPrompt = JSON.stringify(prompts[prompts.length - 1]);
  assert.match(readPrompt, /THE DATE ARITHMETIC IS ALREADY DONE/);
  assert.match(readPrompt, /Do not re-count any day/);
});
