"use strict";

// Templates are flows a customer starts from, so a block type that does not
// exist, an edge to a port that was never drawn, or a branch nothing reaches is
// a broken bot on someone's first day. Nothing checked any of that until now.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const catalog = require("../block-catalog");

/** The TEMPLATES object out of the builder's ESM module. */
function loadTemplates() {
  const file = path.join(__dirname, "..", "..", "frontend", "src", "templates.js");
  const source = fs.readFileSync(file, "utf8").replace(/^export const/m, "const") + "\nmodule.exports = TEMPLATES;";
  const module_ = { exports: {} };
  new Function("module", "exports", source)(module_, module_.exports);
  const templates = module_.exports;
  assert.ok(Object.keys(templates).length >= 8, "expected the full template set, got " + Object.keys(templates).length);
  return templates;
}

const TEMPLATES = loadTemplates();

for (const [key, template] of Object.entries(TEMPLATES)) {
  test(`template ${key} is built from blocks that exist and ports that are drawn`, () => {
    const nodes = template.nodes();
    const edges = template.edges();
    assert.ok(nodes.length >= 10, key + " should be a worked example, not a stub");
    assert.ok(template.name && template.desc, key + " needs a name and a description");

    const byId = new Map(nodes.map((node) => [node.id, node]));
    assert.equal(byId.size, nodes.length, key + " has duplicate node ids");

    for (const node of nodes) {
      const block = catalog.getBlock(node.type);
      assert.ok(block, key + ": no catalog entry for " + node.type);
      // A config key the catalog does not know is a field the builder will not
      // render, so the setting silently does nothing.
      const unknown = Object.keys(node.config || {}).filter((field) => !block.configFields.includes(field));
      assert.deepEqual(unknown, [], key + ": " + node.id + " (" + node.type + ") sets unknown fields");
    }

    for (const edge of edges) {
      assert.ok(byId.has(edge.from), key + ": edge from missing node " + edge.from);
      assert.ok(byId.has(edge.to), key + ": edge to missing node " + edge.to);
      const source = byId.get(edge.from);
      const ports = catalog.outputCount(source.type, source.config);
      assert.ok(edge.fromPort < ports, key + ": " + source.type + " has " + ports + " ports, edge uses " + edge.fromPort);
    }

    // Everything should be reachable from the entry block, or it is dead weight
    // on the canvas that a customer still has to look at.
    const entry = nodes.find((node) => node.type === "welcome") || nodes[0];
    const reached = new Set([entry.id]);
    for (let pass = 0; pass < nodes.length; pass++) {
      for (const edge of edges) if (reached.has(edge.from)) reached.add(edge.to);
    }
    assert.deepEqual(nodes.map((n) => n.id).filter((id) => !reached.has(id)), [], key + " has unreachable blocks");
  });
}

test("the event hall template runs on Google Sheets with no AI block anywhere", () => {
  const nodes = TEMPLATES.eventHall.nodes();
  const aiBlocks = nodes.filter((node) => /ai_|assistant|takeover|sidekick/.test(node.type));
  assert.deepEqual(aiBlocks, [], "this template is meant to behave identically on every run");

  const sheetBlocks = nodes.filter((node) => node.type.startsWith("google_sheets_"));
  assert.deepEqual(sheetBlocks.map((node) => node.type).sort(), [
    "google_sheets_add_row", "google_sheets_find_row", "google_sheets_find_row", "google_sheets_find_row", "google_sheets_update_row",
  ], "availability, booking and cancellation each look the register up for themselves");

  // The owner pastes their own link, so these ship empty on purpose -- but the
  // worksheet and the column names must already be wired or nothing lines up.
  for (const node of sheetBlocks) {
    assert.equal(node.config.spreadsheetUrl, "", node.id + " must ship without a hardcoded spreadsheet");
    assert.equal(node.config.sheetName, "Bookings", node.id + " must target the documented worksheet");
    assert.ok(node.config.errorMessage, node.id + " needs a customer-facing failure message");
  }

  const written = JSON.parse(nodes.find((node) => node.type === "google_sheets_add_row").config.fields);
  assert.deepEqual(Object.keys(written), ["Name", "Event Name", "Date", "Start Time", "End Time", "Status"]);

  // Cancelling marks the row rather than removing it, so the register keeps its
  // history and nothing is destroyed by a customer typing the wrong name.
  const cancel = nodes.find((node) => node.type === "google_sheets_update_row");
  assert.deepEqual(JSON.parse(cancel.config.fields), { Status: "Cancelled" });
});

test("the sports template sells through the employee, with no Cart block", () => {
  // The point of this one is the employee keeping its own basket. A Cart block
  // on the canvas would take the conversation over mid-sale, which is the thing
  // the employee was given its own basket to avoid.
  const nodes = TEMPLATES.sports.nodes();
  assert.equal(nodes.some((n) => n.type === "cart"), false, "no Cart block belongs on this canvas");
  assert.equal(nodes.filter((n) => n.type === "ai_sales_employee").length, 1);

  // Its stock is on the canvas, in blocks the salesperson can actually read.
  const stock = nodes.filter((n) => ["store_catalog", "product_showcase"].includes(n.type));
  assert.ok(stock.length >= 4, "a shop needs more than one shelf");
  for (const node of stock) {
    assert.ok((node.config.products || []).length >= 1, node.id + " has nothing in it");
    for (const product of node.config.products) {
      assert.ok(product.name && product.price, node.id + ": every product needs a name and a price");
      // Every product on this canvas has a photograph that was looked at before
      // it went in. A card with a picture of something the shop does not sell is
      // worse than a card with no picture, so a product without one is not here.
      assert.match(product.image, /^https:\/\/images\.unsplash\.com\/photo-/, node.id + ": " + product.name + " needs a photograph");
    }
  }
});
