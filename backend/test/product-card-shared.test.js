"use strict";

// One product card, wherever a product appears. The Store Catalog, the Mini
// Catalog in card mode, the Product Showcase and the Sales employee each used to
// draw their own, so a shop looked like a different shop depending on which
// block the customer happened to reach.

const test = require("node:test");
const assert = require("node:assert/strict");
const { handleMessage } = require("../engine");
const { pushProductCards, CARDS_MARK } = require("../product-card");

const products = [
  { name: "Classic Watch", price: 1999, specifications: "Stainless steel", description: "Everyday analog watch.", image: "https://cdn.example.com/watch.jpg" },
  { name: "Leather Wallet", price: 899, specifications: "Full grain leather", description: "Slim six-card wallet.", image: "" },
];

const flowWith = (node) => ({
  id: "f1", userId: "u1",
  nodes: [
    { id: "w", type: "welcome", config: { message: "Welcome." } },
    node,
    { id: "after", type: "text", config: { message: "NEXT BLOCK" } },
  ],
  edges: [{ id: "e0", from: "w", fromPort: 0, to: node.id }, { id: "e1", from: node.id, fromPort: 0, to: "after" }],
});

const cardsFrom = (replies) => {
  const payload = replies.find((m) => String(m).startsWith(CARDS_MARK));
  return payload ? JSON.parse(payload.slice(CARDS_MARK.length)) : null;
};

const blocks = {
  store_catalog: { id: "b", type: "store_catalog", config: { title: "Browse", currency: "₹", products } },
  catalog: { id: "b", type: "catalog", config: { title: "Browse", cards: true, items: products } },
  product_showcase: { id: "b", type: "product_showcase", config: { title: "Browse", currency: "₹", products } },
};

for (const [type, node] of Object.entries(blocks)) {
  test(`${type} draws the shared card in the simulator`, async () => {
    const replies = await handleMessage(flowWith(node), "hi", { vars: {} }, undefined, false, { simulator: true });
    const cards = cardsFrom(replies);
    assert.ok(cards, type + " must send the structured card payload");
    assert.equal(cards.length, 2);
    // Read top to bottom, which is the order the card is drawn in.
    assert.equal(cards[0].image, "https://cdn.example.com/watch.jpg");
    assert.equal(cards[0].title, "Classic Watch");
    assert.match(cards[0].description, /Stainless steel · Everyday analog watch\./);
    assert.equal(cards[0].buttonLabel, "Add to Cart 1");
    assert.equal(cards[1].buttonLabel, "Add to Cart 2");
  });

  test(`${type} sends WhatsApp the card it can draw`, async () => {
    const replies = await handleMessage(flowWith(node), "hi", { vars: {} }, undefined, false, {});
    assert.equal(cardsFrom(replies), null, "the structured payload is a drawing, not something to send a customer");
    const text = replies.join("\n");
    assert.match(text, /MEDIA:/, "a product with a photograph sends it");
    assert.match(text, /Add to Cart 1/);
    assert.match(text, /Leather Wallet/, "a product with no photograph still reaches the customer");
  });
}

test("the Sales employee's cards are the same cards", () => {
  // Its numbering runs across the conversation rather than per message, which is
  // the only thing that differs, and it is a label not a layout.
  const out = [];
  pushProductCards(out, products, { label: (i) => `Add to Cart ${i + 3}`, simulator: true });
  const cards = cardsFrom(out);
  assert.equal(cards[0].title, "Classic Watch");
  assert.equal(cards[0].buttonLabel, "Add to Cart 3");
  assert.equal(cards[1].buttonLabel, "Add to Cart 4");
});

test("a product with no price carries no button and quotes no price", () => {
  const out = [];
  pushProductCards(out, [{ name: "Coming soon", description: "Not yet on sale." }], { simulator: true });
  const cards = cardsFrom(out);
  assert.equal(cards[0].buttonLabel, "");
  assert.deepEqual(cards[0].variants, []);
});

test("nothing to show sends nothing at all", () => {
  const out = [];
  pushProductCards(out, [], { simulator: true });
  pushProductCards(out, null, { simulator: false });
  assert.deepEqual(out, []);
});
