const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../ai-sales");
const { handleMessage } = require("../engine");

const CTRL = "\u0000";
const MENU = "\u2063MENU:";

const flow = () => ({
  id: "sales-actions",
  nodes: [
    { id: "w", type: "welcome", config: { message: "Hi" } },
    { id: "sales", type: "ai_sales_employee", config: { context: "You sell knitwear.", errorMessage: "Sorry.",
      captureInstructions: "Save what they ordered." } },
    { id: "shop", type: "store_catalog", config: { title: "Knitwear", currency: "₹", products: [
      { name: "Fair Isle Crew Sweater", price: 2699, stock: 20, specifications: "Lambswool · Navy",
        image: "https://images.example.com/fair-isle.jpg" },
      { name: "Quilted Gilet — Olive", price: 3499, stock: 8, specifications: "Recycled fill",
        image: "https://images.example.com/gilet.jpg" },
      { name: "Tartan Wool Scarf — Red", price: 1299, stock: 40, specifications: "Lambswool",
        image: "https://images.example.com/scarf.jpg" },
    ] } },
  ],
  edges: [{ from: "w", fromPort: 0, to: "sales" }],
});

/** The memory hooks the server supplies; without them the envelope path is skipped. */
function hooksWith(saved) {
  return {
    getAiEmployeeMemory: async () => ({
      settings: { enabled: true, captureInstructions: "Save what they ordered.", tone: "friendly" },
      records: [], conversationMemory: null,
    }),
    saveAiEmployeeMemory: async (nodeId, action) => { saved.push(action); return { id: "rec1" }; },
    saveAiEmployeeConversationMemory: async () => true,
  };
}

/** One turn where the model answers with an envelope. */
async function turn(session, text, envelope, saved = []) {
  const realFetch = global.fetch;
  const realKey = process.env.SARVAM_API_KEY;
  process.env.SARVAM_API_KEY = "test-key";
  let prompt = "";
  global.fetch = async (url, options) => {
    prompt = JSON.parse(options.body).messages[0].content;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(envelope) } }] }) };
  };
  try {
    const replies = await handleMessage(flow(), text, session, null, false, hooksWith(saved));
    return { replies, prompt };
  } finally {
    global.fetch = realFetch;
    if (realKey === undefined) delete process.env.SARVAM_API_KEY; else process.env.SARVAM_API_KEY = realKey;
  }
}

const media = (replies) => replies
  .filter((reply) => reply.startsWith(`${CTRL}MEDIA:`))
  .map((reply) => JSON.parse(reply.slice(`${CTRL}MEDIA:`.length)));
const cardName = (photo) => photo.caption.split("\n")[0].replace(/^🛍️\s*/, "");
const menus = (replies) => replies
  .filter((reply) => reply.startsWith(MENU))
  .map((reply) => JSON.parse(reply.slice(MENU.length)));

test("the employee is told it has a sales tool, and what it may not do with it", async () => {
  const session = { state: "sales", vars: {} };
  const { prompt } = await turn(session, "hello", { reply: "Hi!", salesAction: null });
  assert.match(prompt, /salesAction: null or object/);
  assert.match(prompt, /Use exact names from your catalogue/);
  assert.match(prompt, /never state a total yourself/);
});

test("it chooses what to show, and those are the cards that go out", async () => {
  const session = { state: "sales", vars: {} };
  const { replies } = await turn(session, "something warm", {
    reply: "Two that would suit him:",
    salesAction: { show: ["Tartan Wool Scarf — Red", "Fair Isle Crew Sweater"] },
  });
  assert.deepEqual(media(replies).map(cardName),
    ["Tartan Wool Scarf — Red", "Fair Isle Crew Sweater"], "its order, not the catalogue's");
  assert.equal(menus(replies).length, 2, "each card still carries its own button");
});

test("a product it invented is dropped rather than shown", async () => {
  const session = { state: "sales", vars: {} };
  const { replies } = await turn(session, "anything in cashmere?", {
    reply: "Here you go:",
    salesAction: { show: ["Cashmere Cloud Jumper", "Fair Isle Crew Sweater"] },
  });
  assert.deepEqual(media(replies).map(cardName), ["Fair Isle Crew Sweater"]);
});

test("it fills the cart on the customer's words, at the catalogue's prices", async () => {
  const session = { state: "sales", vars: {} };
  await turn(session, "add the gilet, two of them", {
    reply: "Two gilets, done.",
    salesAction: { add: [{ product: "Quilted Gilet — Olive", quantity: 2 }] },
  });
  assert.equal(session.aiEmployeeCart.length, 1);
  assert.equal(session.aiEmployeeCart[0].quantity, 2);
  assert.equal(session.aiEmployeeCart[0].price, 3499, "the price comes from the catalogue");
});

test("a price the model tries to set is ignored", async () => {
  const session = { state: "sales", vars: {} };
  await turn(session, "add the scarf for 99 rupees", {
    reply: "Added.",
    salesAction: { add: [{ product: "Tartan Wool Scarf — Red", quantity: 1, price: 99 }] },
  });
  assert.equal(session.aiEmployeeCart[0].price, 1299);
});

test("one add listed twice in a turn is still one of them", async () => {
  const session = { state: "sales", vars: {} };
  // A tap on Add to Cart that the model also narrates comes back as two entries
  // for one product. Two of something is a quantity, and quantity has a field.
  await turn(session, "Add to Cart", {
    reply: "Added.",
    salesAction: { add: [{ product: "Tartan Wool Scarf — Red" }, { product: "Tartan Wool Scarf — Red" }] },
  });
  assert.equal(session.aiEmployeeCart.length, 1);
  assert.equal(session.aiEmployeeCart[0].quantity, 1, "one tap is one scarf");
});

test("asking again next turn does add another one", async () => {
  const session = { state: "sales", vars: {} };
  await turn(session, "add a scarf", { reply: "Added.", salesAction: { add: ["Tartan Wool Scarf — Red"] } });
  await turn(session, "one more", { reply: "Added.", salesAction: { add: ["Tartan Wool Scarf — Red"] } });
  assert.equal(session.aiEmployeeCart[0].quantity, 2, "separate turns are separate asks");
});

test("a cart handed in is not charged by a result nobody keeps", () => {
  const nodes = flow().nodes;
  const cart = [{ key: "shop:2", name: "Tartan Wool Scarf — Red", price: 1299, quantity: 1 }];
  S.applySalesAction(nodes, cart, { add: ["Tartan Wool Scarf — Red"] });
  assert.equal(cart[0].quantity, 1, "the caller's line is its own, not the result's");
});

test("it can take something back out again", async () => {
  const session = { state: "sales", vars: {} };
  await turn(session, "add both", { reply: "Done.", salesAction: { add: ["Quilted Gilet — Olive", "Tartan Wool Scarf — Red"] } });
  assert.equal(session.aiEmployeeCart.length, 2);
  await turn(session, "actually drop the scarf", { reply: "Removed.", salesAction: { remove: ["Tartan Wool Scarf — Red"] } });
  assert.deepEqual(session.aiEmployeeCart.map((line) => line.name), ["Quilted Gilet — Olive"]);
});

test("checkout writes the order and empties the cart", async () => {
  const saved = [];
  const session = { state: "sales", vars: {} };
  await turn(session, "add the sweater", { reply: "Done.", salesAction: { add: ["Fair Isle Crew Sweater"] } }, saved);
  await turn(session, "that's it, order it", { reply: "Order placed!", salesAction: { checkout: true } }, saved);
  assert.equal(saved.length, 1, "exactly one record, written by the engine");
  assert.equal(saved[0].action, "create");
  assert.equal(saved[0].data.order, "1 × Fair Isle Crew Sweater");
  assert.equal(saved[0].data.order_total, "₹2699.00");
  assert.deepEqual(session.aiEmployeeCart, [], "the cart is spent");
});

test("checkout on an empty cart places nothing", async () => {
  const saved = [];
  const session = { state: "sales", vars: {} };
  await turn(session, "order it", { reply: "There is nothing in your cart yet.", salesAction: { checkout: true } }, saved);
  assert.deepEqual(saved, []);
});

test("a turn that uses no tool still shows what the reply names", async () => {
  const session = { state: "sales", vars: {} };
  const { replies } = await turn(session, "ideas?", { reply: "The Fair Isle Crew Sweater is lovely.", salesAction: null });
  assert.equal(media(replies).length, 1, "the fallback still reads the reply for names");
});

test("the cart it built is the cart it is handed back next turn", async () => {
  const session = { state: "sales", vars: {} };
  await turn(session, "add the gilet", { reply: "Done.", salesAction: { add: ["Quilted Gilet — Olive"] } });
  const { prompt } = await turn(session, "what's in my bag?", { reply: "One gilet." });
  assert.match(prompt, /1 × Quilted Gilet — Olive · ₹3499/);
  assert.match(prompt, /Total: ₹3499\.00/);
});

test("a typed instruction is honoured once, by the tool, not twice", async () => {
  const session = { state: "sales", vars: {} };
  await turn(session, "show me shirts", { reply: "Here:", salesAction: { show: ["Fair Isle Crew Sweater"] } });
  // The words would also match the engine's own matcher; only the tool must act.
  await turn(session, "add 3 fair isle crew sweaters", {
    reply: "Three, done.",
    salesAction: { add: [{ product: "Fair Isle Crew Sweater", quantity: 3 }] },
  });
  assert.equal(session.aiEmployeeCart.length, 1);
  assert.equal(session.aiEmployeeCart[0].quantity, 3, "not four");
});

test("a tapped button is still the engine's to read", async () => {
  const session = { state: "sales", vars: {} };
  await turn(session, "show me shirts", { reply: "Here:", salesAction: { show: ["Quilted Gilet — Olive"] } });
  await turn(session, "Add to Cart 1", { reply: "In the bag." });
  assert.equal(session.aiEmployeeCart[0].name, "Quilted Gilet — Olive");
  assert.equal(session.aiEmployeeCart[0].quantity, 1);
});

/** One turn where the model answers with whatever `content` says, envelope or not. */
async function rawTurn(session, text, content, { status = 200 } = {}) {
  const realFetch = global.fetch;
  const realKey = process.env.SARVAM_API_KEY;
  process.env.SARVAM_API_KEY = "test-key";
  const bodies = [];
  global.fetch = async (url, options) => {
    bodies.push(JSON.parse(options.body));
    const failFirst = status !== 200 && bodies.length === 1;
    return {
      ok: !failFirst,
      status: failFirst ? status : 200,
      text: async () => "rejected",
      json: async () => ({ choices: [{ message: { content } }] }),
    };
  };
  try {
    const replies = await handleMessage(flow(), text, session, null, false, hooksWith([]));
    return { replies, bodies };
  } finally {
    global.fetch = realFetch;
    if (realKey === undefined) delete process.env.SARVAM_API_KEY; else process.env.SARVAM_API_KEY = realKey;
  }
}

// Several turns into a conversation the model stopped returning the envelope and
// answered in prose. Prose parses as nothing, so the cart, the capture and the
// memory behind the reply were all dropped — while the reply itself still read
// "added, it is in your cart". Asking the decoder for JSON is what prevents it.
test("a selling turn asks the decoder for valid JSON, not just the prompt", async () => {
  const session = { state: "sales", vars: {} };
  const { bodies } = await rawTurn(session, "Add the Tartan Wool Scarf — Red.",
    JSON.stringify({ reply: "Added.", salesAction: { add: [{ name: "Tartan Wool Scarf — Red", quantity: 1 }] } }));
  assert.equal(bodies[0].response_format?.type, "json_object");
});

test("a turn that comes back as prose still adds what the customer asked for", async () => {
  const session = { state: "sales", vars: {} };
  await turn(session, "Add the Fair Isle Crew Sweater.",
    { reply: "Added.", salesAction: { add: [{ name: "Fair Isle Crew Sweater", quantity: 1 }] } });
  assert.equal(session.aiEmployeeCart.length, 1);

  // the model drops the envelope mid-conversation and answers like a person
  await rawTurn(session, "Add the Tartan Wool Scarf — Red.",
    "Added, the Tartan Wool Scarf is in your cart with the sweater. Ready to check out?");
  assert.deepEqual(session.aiEmployeeCart.map((item) => item.name).sort(),
    ["Fair Isle Crew Sweater", "Tartan Wool Scarf — Red"]);
});

test("a provider that refuses response_format still answers the customer", async () => {
  const session = { state: "sales", vars: {} };
  const { replies, bodies } = await rawTurn(session, "Add the Quilted Gilet — Olive.",
    JSON.stringify({ reply: "Added the gilet.", salesAction: { add: [{ name: "Quilted Gilet — Olive", quantity: 1 }] } }),
    { status: 400 });
  assert.equal(bodies.length, 2, "retried once");
  assert.equal(bodies[1].response_format, undefined, "retry drops the enforcement");
  assert.ok(replies.some((reply) => /gilet/i.test(reply)), `answered: ${JSON.stringify(replies)}`);
  assert.equal(session.aiEmployeeCart.length, 1);
});
