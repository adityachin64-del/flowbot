"use strict";

// A shop window rather than a list: the simulator draws real cards with the
// buttons under the row, WhatsApp gets the photograph-and-caption card it can
// actually render, and both hand over to the one cart.

const test = require("node:test");
const assert = require("node:assert/strict");
const { handleMessage } = require("../engine");

const products = [
  { name: "Classic Watch", price: 1999, specifications: "Stainless steel", description: "Everyday analog watch.", image: "https://cdn.example.com/watch.jpg" },
  { name: "Leather Wallet", price: 899, specifications: "Full grain leather", description: "Slim six-card wallet.", image: "" },
];
const flow = (config) => ({
  id: "f1", userId: "u1",
  nodes: [
    { id: "w", type: "welcome", config: { message: "Welcome." } },
    { id: "shop", type: "product_showcase", config },
    { id: "after", type: "text", config: { message: "NEXT BLOCK" } },
  ],
  edges: [{ id: "e0", from: "w", fromPort: 0, to: "shop" }, { id: "e1", from: "shop", fromPort: 0, to: "after" }],
});
const config = { title: "Our picks", currency: "₹", products };

test("the simulator gets one card payload and the buttons under it", async () => {
  const session = { vars: {} };
  const replies = await handleMessage(flow(config), "hi", session, undefined, false, { simulator: true });
  const payload = replies.find((m) => String(m).startsWith("__FLOWBOT_PRODUCT_CARDS__:"));
  assert.ok(payload, "a structured card payload is required for the grid");
  const cards = JSON.parse(payload.slice("__FLOWBOT_PRODUCT_CARDS__:".length));
  assert.equal(cards.length, 2);
  // The renderer reads title, image, description and a variant price.
  assert.equal(cards[0].title, "Classic Watch");
  assert.equal(cards[0].image, "https://cdn.example.com/watch.jpg");
  assert.match(cards[0].description, /Stainless steel/);
  assert.deepEqual(cards[0].variants, [{ price: "1999", currencyCode: "₹" }]);

  // One menu message carries every button, so they sit under the row of cards.
  const menu = replies.find((m) => String(m).includes("MENU:"));
  const parsed = JSON.parse(String(menu).slice(String(menu).indexOf("MENU:") + 5));
  assert.deepEqual(parsed.options, ["Add to Cart 1", "Add to Cart 2"]);
  assert.equal(session.state, "mini_store|shop|select");
});

test("WhatsApp gets the card it can draw, one per product", async () => {
  const session = { vars: {} };
  const replies = await handleMessage(flow(config), "hi", session, undefined, false, {});
  assert.equal(replies.some((m) => String(m).startsWith("__FLOWBOT_PRODUCT_CARDS__:")), false,
    "the structured payload is a simulator drawing, not something to send a customer");
  const text = replies.join("\n");
  assert.match(text, /MEDIA:/, "a product with a photograph sends it");
  assert.match(text, /Add to Cart 1/);
  assert.match(text, /Add to Cart 2/);
  // A product with no image still reaches the customer, words and button intact.
  assert.match(text, /Leather Wallet/);
});

test("a button leads into the shared cart", async () => {
  const session = { vars: {} };
  await handleMessage(flow(config), "hi", session, undefined, false, { simulator: true });
  const replies = await handleMessage(flow(config), "2", session, undefined, false, { simulator: true });
  assert.match(replies.join("\n"), /How many Leather Wallet/);
  assert.equal(session.state, "mini_store|shop|quantity");
});

test("the block waits for a choice instead of running on", async () => {
  const session = { vars: {} };
  const replies = await handleMessage(flow(config), "hi", session, undefined, false, { simulator: true });
  assert.equal(/NEXT BLOCK/.test(replies.join("\n")), false);
});

test("an empty showcase says so and carries on rather than hanging", async () => {
  const session = { vars: {} };
  const replies = await handleMessage(flow({ ...config, products: [] }), "hi", session, undefined, false, { simulator: true });
  assert.match(replies.join("\n"), /NEXT BLOCK/);
  assert.notEqual(session.state, "mini_store|shop|select");
});

test("the owner's own button wording is used", async () => {
  const session = { vars: {} };
  const replies = await handleMessage(flow({ ...config, buttonLabel: "Buy now" }), "hi", session, undefined, false, { simulator: true });
  assert.match(replies.join("\n"), /Buy now 1/);
});
