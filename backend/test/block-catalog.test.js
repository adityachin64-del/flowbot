const test = require("node:test");
const assert = require("node:assert/strict");
const catalog = require("../block-catalog");
const assistant = require("../assistant");

const fs = require("node:fs");
const path = require("node:path");

// Block types the builder offers, read from the builder itself. The count used to
// be written here as a number, which went stale every time a block shipped -- and
// while it was stale it hid four Google Sheets blocks that existed in the palette
// and ran in the engine but were missing from the catalog, so AI Builder could not
// place any of them. Reading the real list means that drift fails here instead.
function frontendBlockTypes() {
  const source = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "src", "app", "config.jsx"), "utf8");
  const start = source.indexOf("const NODE_TYPES");
  assert.notEqual(start, -1, "NODE_TYPES not found in the builder config");
  const open = source.indexOf("{", start);
  let depth = 0, end = -1;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) { end = i; break; }
  }
  assert.notEqual(end, -1, "NODE_TYPES object is not brace-balanced");
  const types = [];
  let nesting = 0;
  for (const line of source.slice(open + 1, end).split("\n")) {
    const match = nesting === 0 && line.match(/^ {2}([a-z0-9_]+)\s*:/);
    if (match) types.push(match[1]);
    for (const ch of line) {
      if ("{[(".includes(ch)) nesting++;
      else if ("}])".includes(ch)) nesting--;
    }
  }
  // A parse that quietly returns nothing would make every assertion below vacuous.
  assert.ok(types.length > 50, "expected to read a full block list, got " + types.length);
  return types;
}

test("catalog covers every frontend built-in block and custom block", () => {
  const catalogTypes = new Set(catalog.BLOCKS.map((block) => block[0]));
  const missing = frontendBlockTypes().filter((type) => !catalogTypes.has(type));
  assert.deepEqual(missing, [], "builder blocks absent from the catalog, so AI Builder cannot place them");
  // "custom" is assembled from steps rather than offered as a palette entry, so it
  // is the one type that lives in the catalog without a NODE_TYPES definition.
  const frontendTypes = new Set(frontendBlockTypes());
  assert.deepEqual([...catalogTypes].filter((type) => !frontendTypes.has(type)), ["custom"]);
  assert.equal(new Set(catalog.BLOCKS.map((block) => block[0])).size, catalog.BLOCKS.length);
  // "cards" is additive and defaults off, so a Mini Catalog already running still
  // sends the same numbered list it always did. Title and items are untouched.
  assert.deepEqual(catalog.getBlock("catalog").configFields, ["title", "items", "cards"]);
  assert.deepEqual(catalog.getBlock("store_catalog").configFields, ["title", "currency", "products"]);
  assert.deepEqual(catalog.getBlock("ai_shopping_assistant").configFields, ["greeting", "context"]);
  for (const [type, label, description, fields] of catalog.BLOCKS) {
    assert.ok(label, type + " has a label");
    assert.ok(description, type + " has a description");
    assert.ok(Array.isArray(fields), type + " has config fields");
    assert.ok(assistant.ALLOWED_TYPES.has(type), type + " is allowed by AI Builder");
  }
});

test("resolver handover is available with exact config and terminal output rule", () => {
  const block = catalog.getBlock("human_handoff_resolver");
  assert.equal(block.label, "Human Handover (Resolver)");
  assert.deepEqual(block.configFields, ["resolverName", "countryCode", "phone", "message"]);
  assert.equal(catalog.outputCount("human_handoff_resolver"), 0);
  assert.equal(assistant.ALLOWED_TYPES.has("human_handoff_resolver"), true);
});

test("output port counts follow configured branch options", () => {
  assert.equal(catalog.outputCount("menu", { options: ["A", "B", "C"] }), 3);
  assert.equal(catalog.outputCount("interactive_list", { options: ["A", "B"] }), 2);
  assert.equal(catalog.outputCount("order_billing"), 1);
  assert.equal(catalog.outputCount("global_variables"), 1);
  assert.equal(catalog.outputCount("store_catalog"), 1);
  assert.equal(catalog.outputCount("cart"), 1);
  assert.equal(catalog.outputCount("math_operations"), 1);
  assert.equal(catalog.outputCount("business_hours"), 2);
  assert.equal(catalog.outputCount("csat"), 5);
  assert.equal(catalog.outputCount("goodbye"), 0);
  assert.equal(catalog.outputCount("custom", { steps: [{ kind: "choice", options: ["A", "B"] }] }), 2);
});

test("block search returns matching type and capability", () => {
  assert.ok(catalog.searchBlocks("resolver ticket").some((block) => block.type === "human_handoff_resolver"));
  assert.ok(catalog.searchBlocks("HTTP API").some((block) => block.type === "http_request"));
});

test("Shopify workflow blocks are part of the canonical MCP and AI Builder catalog", () => {
  const types = [
    "shopify_trigger", "shopify_action", "shopify_list_products", "shopify_search_products",
    "shopify_get_product", "shopify_get_inventory", "shopify_create_product", "shopify_update_product",
    "shopify_list_orders", "shopify_get_order", "shopify_update_order", "shopify_add_order_tags",
    "shopify_create_draft_order"
  ];
  for (const type of types) {
    const block = catalog.getBlock(type);
    assert.ok(block, type + " is discoverable");
    assert.equal(assistant.ALLOWED_TYPES.has(type), true, type + " is allowed by AI Builder");
    assert.equal(block.outputs, type === "shopify_trigger" ? 1 : 2);
  }
  assert.deepEqual(catalog.getBlock("shopify_list_products").configFields,
    ["shop", "action", "saveAs", "errorMessage"]);
  assert.ok(catalog.PORT_RULES.some((rule) => rule.includes("Shopify action nodes")));
});

test("the Google Sheets blocks are placeable and branch on success and failure", () => {
  for (const type of ["google_sheets_add_row", "google_sheets_find_row", "google_sheets_update_row", "google_sheets_get_rows"]) {
    const block = catalog.getBlock(type);
    assert.ok(block, type + " is in the catalog");
    assert.equal(catalog.outputCount(type), 2, type + " branches two ways");
    assert.ok(assistant.ALLOWED_TYPES.has(type), type + " is placeable by AI Builder");
    assert.ok(block.configFields.includes("spreadsheetUrl"), type + " takes a spreadsheet");
    assert.ok(block.configFields.includes("sheetName"), type + " takes a worksheet");
  }
  assert.ok(catalog.getBlock("google_sheets_add_row").configFields.includes("fields"));
  assert.ok(catalog.getBlock("google_sheets_find_row").configFields.includes("matchColumn"));
});
