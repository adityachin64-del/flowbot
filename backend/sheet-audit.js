"use strict";

// Who changed the register, and what they changed.
//
// The AI employee can append, edit and delete rows in an owner's spreadsheet on a
// customer's say-so. Google records that a change happened and the sheet shows the
// result, but neither says which conversation caused it, so an owner finding a row
// gone had no way to ask anyone about it. These are the lines that go to the number
// the owner nominated in the Learning Center.

// Reads are not changes. Only these touch what is in the sheet.
const CHANGE_ACTIONS = new Set([
  "append_rows", "write", "write_range", "update_rows",
  "delete_row", "delete_rows", "clear_range", "sort_range",
  "add_sheet", "delete_sheet", "rename_sheet",
]);

const VERB = {
  append_rows: "added to", write: "overwrote", write_range: "overwrote",
  update_rows: "edited", delete_row: "deleted a row from", delete_rows: "deleted rows from",
  clear_range: "cleared", sort_range: "re-sorted", add_sheet: "created the tab",
  delete_sheet: "deleted the tab", rename_sheet: "renamed the tab",
};

const isChange = (action) => CHANGE_ACTIONS.has(String(action || ""));

const clip = (value, max) => {
  const text = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
};

/**
 * One readable line per change: who, what, where, and how much moved.
 *
 * Deliberately short. It goes to WhatsApp, where an owner reads it on a phone
 * between other things, and a log nobody reads protects nobody.
 */
function changeLine({ action, sheetName, actor, result, values, matchColumn, matchValue, at = new Date() }) {
  const verb = VERB[String(action)] || "changed";
  const where = clip(sheetName, 40) || "the sheet";
  const who = clip(actor, 40) || "someone";
  const parts = [`📝 ${who} ${verb} ${where}`];

  const changed = Number(result?.changed);
  if (Number.isFinite(changed)) parts.push(`${changed} row${changed === 1 ? "" : "s"}`);
  if (matchColumn) parts.push(`where ${clip(matchColumn, 24)} = ${clip(matchValue, 40)}`);

  // What actually went in, so the owner can tell a correction from a mistake.
  const detail = values && typeof values === "object" && !Array.isArray(values)
    ? Object.entries(values).slice(0, 6).map(([k, v]) => `${clip(k, 20)}: ${clip(v, 30)}`).join(", ")
    : "";

  const stamp = at.toISOString().slice(0, 16).replace("T", " ");
  return [parts.join(" · "), detail, `${stamp} UTC`].filter(Boolean).join("\n");
}

module.exports = { isChange, changeLine, CHANGE_ACTIONS };
