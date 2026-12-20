"use strict";

// Google Sheets operations belong to every AI Employee variant, not just one.
// The link the employee works from is whatever the owner put in the Flow
// description or the uploaded business PDF, so these tests drive each block type
// through a real handleMessage turn and assert the sheet action actually reached
// the execution hook.

const test = require("node:test");
const assert = require("node:assert/strict");
const { handleMessage, canonicalSheetsAction, supportedSheetsActions } = require("../engine");
const { findSpreadsheetReferences } = require("../google-sheets");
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
async function runTurn(type, message, { envelope, nodeConfig = {}, pdfChunks = [] } = {}) {
  const calls = [];
  const flow = {
    id: "flow-1",
    userId: "owner-1",
    nodes: [{ id: "employee", type, config: { context: "Front desk assistant.", ...nodeConfig } }],
    edges: [],
  };
  const session = { state: "employee", vars: {}, aiEmployeeAutonomousNodeId: "employee" };

  const hooks = {
    getAiEmployeeMemory: async () => ({
      settings: { enabled: false, captureInstructions: "", tone: "friendly", customTone: "" },
      records: [],
      conversationMemory: null,
    }),
    // Exactly what server.js builds: links scraped from the Flow nodes and the PDF.
    getAiEmployeeGoogleSheetsSources: async () =>
      findSpreadsheetReferences(flow.nodes, [], [], [], pdfChunks),
    executeAiEmployeeGoogleSheetsAction: async (action) => {
      calls.push(action);
      return { range: "'Bookings'!A1:C3", values: [["Date", "Start Time", "End Time"], ["30/12/2026", "14:00", "15:00"]] };
    },
  };

  const originalFetch = global.fetch;
  const originalKey = process.env.SARVAM_API_KEY;
  process.env.SARVAM_API_KEY = "test-key";
  global.fetch = async () => completion(JSON.stringify(envelope));
  try {
    const replies = await handleMessage(flow, message, session, undefined, false, hooks);
    return { calls, replies };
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
