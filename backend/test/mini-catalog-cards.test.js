"use strict";

// The Mini Catalog listed products as numbered text while the Store Catalog drew
// cards with a button. Card mode lets the first be sold through the second's
// cart, and stays off by default so nothing already running changes.

const test = require("node:test");
const assert = require("node:assert/strict");
const { handleMessage } = require("../engine");

const items = [
  { name: "Classic Sneakers", price: "₹1,999" },
  { name: "Travel Backpack", price: "₹1,499" },
];
const flowWith = (config) => ({
  id: "f1", userId: "u1",
  nodes: [
    { id: "w", type: "welcome", config: { message: "Welcome." } },
    { id: "cat", type: "catalog", config },
    { id: "after", type: "text", config: { message: "NEXT BLOCK" } },
  ],
  edges: [
    { id: "e0", from: "w", fromPort: 0, to: "cat" },
    { id: "e1", from: "cat", fromPort: 0, to: "after" },
  ],
});

test("off by default, the block still sends the numbered list it always sent", async () => {
  const session = { vars: {} };
  const replies = await handleMessage(flowWith({ title: "Popular products", items }), "hi", session);
  const text = replies.join("\n");
  assert.match(text, /1\. Classic Sneakers/);
  assert.match(text, /2\. Travel Backpack/);
  assert.equal(/Add to Cart/.test(text), false);
  // The flow carries on to the next block, as a list always has.
  assert.match(text, /NEXT BLOCK/);
});

test("card mode sends one card per product, each with its own button", async () => {
  const session = { vars: {} };
  const replies = await handleMessage(flowWith({ title: "Popular products", cards: true, items }), "hi", session);
  const text = replies.join("\n");
  // The button reads the same on every card; what tells them apart is the id it
  // reports, which the customer never sees.
  assert.equal((text.match(/"Add to Cart"/g) || []).length, 2);
  assert.match(text, /"optionIds":\["cart:0"\]/);
  assert.match(text, /"optionIds":\["cart:1"\]/);
  assert.match(text, /Classic Sneakers/);
  // Cards wait for a choice rather than running on into the next block.
  assert.equal(/NEXT BLOCK/.test(text), false);
  assert.equal(session.state, "mini_store|cat|select");
});

test("the button leads into the same cart the Store Catalog uses", async () => {
  const session = { vars: {} };
  await handleMessage(flowWith({ title: "Popular products", cards: true, items }), "hi", session);
  const replies = await handleMessage(flowWith({ title: "Popular products", cards: true, items }), "cart:0", session);
  assert.match(replies.join("\n"), /How many Classic Sneakers/);
  assert.equal(session.state, "mini_store|cat|quantity");
});

test("card mode stops at three products, the limit the buttons allow", async () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ name: "Item " + (i + 1), price: "₹100" }));
  const session = { vars: {} };
  const replies = await handleMessage(flowWith({ cards: true, items: many }), "hi", session);
  const text = replies.join("\n");
  assert.match(text, /"optionIds":\["cart:2"\]/);
  assert.equal(/"optionIds":\["cart:3"\]/.test(text), false);
});

test("an empty card-mode catalog falls back to the list rather than hanging", async () => {
  const session = { vars: {} };
  const replies = await handleMessage(flowWith({ title: "Empty", cards: true, items: [] }), "hi", session);
  assert.match(replies.join("\n"), /NEXT BLOCK/);
});
