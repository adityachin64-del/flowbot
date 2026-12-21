const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../ai-sales");
const { handleMessage } = require("../engine");

const CTRL = "\u0000";

const flow = () => ({
  id: "sales-images",
  nodes: [
    { id: "w", type: "welcome", config: { message: "Hi" } },
    { id: "sales", type: "ai_sales_employee", config: { context: "You sell knitwear.", errorMessage: "Sorry." } },
    { id: "shop", type: "store_catalog", config: { title: "Knitwear", currency: "₹", products: [
      { name: "Fair Isle Crew Sweater", price: 2699, stock: 20, specifications: "Lambswool · Navy · S–XXL",
        image: "https://images.example.com/fair-isle.jpg" },
      { name: "Quilted Gilet — Olive", price: 3499, stock: 8, specifications: "Recycled fill · S–XXL",
        image: "https://images.example.com/gilet.jpg" },
      { name: "Wool Socks — Box of 3", price: 899, stock: 50, specifications: "Merino · UK 6–11" },
      { name: "Merino Roll Neck", price: 2899, image: "https://images.example.com/rollneck.jpg" },
      { name: "Lambswool V-Neck", price: 2399, image: "https://images.example.com/vneck.jpg" },
      { name: "Shawl Collar Cardigan", price: 3799, image: "https://images.example.com/shawl.jpg" },
      { name: "Thermal Henley", price: 1599, image: "https://images.example.com/henley.jpg" },
      { name: "Corduroy Shirt", price: 2499, image: "https://images.example.com/cord.jpg" },
      { name: "Mystery Knit", image: "https://images.example.com/mystery.jpg" },
    ] } },
    { id: "cart", type: "cart", config: { title: "Your bag", currency: "₹", checkoutMessage: "Order received." } },
  ],
  edges: [{ from: "w", fromPort: 0, to: "sales" }],
});

/** Run one customer turn with the model replying exactly `reply`. */
async function turn(reply, text = "show me something warm", session = { state: "sales", vars: {} }) {
  const realFetch = global.fetch;
  const realKey = process.env.SARVAM_API_KEY;
  process.env.SARVAM_API_KEY = "test-key";
  global.fetch = async () => ({
    ok: true, status: 200,
    json: async () => ({ choices: [{ message: { content: reply } }] }),
    text: async () => JSON.stringify({ choices: [{ message: { content: reply } }] }),
  });
  try {
    return await handleMessage(flow(), text, session);
  } finally {
    global.fetch = realFetch;
    if (realKey === undefined) delete process.env.SARVAM_API_KEY; else process.env.SARVAM_API_KEY = realKey;
  }
}

const MENU = "\u2063MENU:";
const media = (replies) => replies
  .filter((reply) => reply.startsWith(`${CTRL}MEDIA:`))
  .map((reply) => JSON.parse(reply.slice(`${CTRL}MEDIA:`.length)));

test("naming a product sends its photograph", async () => {
  const replies = await turn("The Fair Isle Crew Sweater at ₹2,699 would suit him.");
  const photos = media(replies);
  assert.equal(photos.length, 1);
  assert.equal(photos[0].url, "https://images.example.com/fair-isle.jpg");
  assert.equal(photos[0].mediaType, "image");
  assert.equal(cardName(photos[0]), "Fair Isle Crew Sweater");
  assert.match(photos[0].caption, /Price: ₹2699/);
});

test("a product named without its colour still matches", async () => {
  const photos = media(await turn("Try the Quilted Gilet — it layers over anything."));
  assert.equal(photos.length, 1);
  assert.equal(photos[0].url, "https://images.example.com/gilet.jpg");
});

test("a product with no photo sends no media, and nothing breaks", async () => {
  const replies = await turn("Wool Socks — Box of 3 are ₹899 and always welcome.");
  assert.deepEqual(media(replies), []);
  assert.match(replies.join("\n"), /Wool Socks/);
});

test("a reply that names nothing sends no photos", async () => {
  assert.deepEqual(media(await turn("Happy to help — who is the gift for?")), []);
});

test("an image link the model pasted is replaced by the photo itself", async () => {
  const replies = await turn("Here it is: Fair Isle Crew Sweater https://images.example.com/fair-isle.jpg ₹2,699");
  const text = replies.filter((reply) => !reply.startsWith(CTRL)).join("\n");
  assert.doesNotMatch(text, /https:\/\/images\.example\.com/, "the raw link should not reach the customer");
  assert.match(text, /Fair Isle Crew Sweater/);
  assert.equal(media(replies)[0].url, "https://images.example.com/fair-isle.jpg");
});

test("links that are not catalogue images are left alone", () => {
  const kept = S.stripImageLinks(flow().nodes, "Pay here: https://rzp.io/l/aurelia");
  assert.equal(kept, "Pay here: https://rzp.io/l/aurelia");
});

test("five photos go out in one turn, and the rest are offered", () => {
  const nodes = [{ type: "store_catalog", config: { currency: "₹", products:
    Array.from({ length: 8 }, (_, i) => ({ name: `Cable Sweater Number ${i + 1}`, price: 1999, image: `https://img.example.com/${i}.jpg` })) } }];
  const named = Array.from({ length: 8 }, (_, i) => `Cable Sweater Number ${i + 1}`).join(", ");
  assert.equal(S.productImages(nodes, named).length, 5, "the default batch is five");
  assert.equal(S.productImages(nodes, named, { max: 0 }).length, 8, "the caller can see them all");
});

test("the playbook tells the model not to paste links or list products as text", () => {
  assert.match(S.SALES_PLAYBOOK, /never paste an image link/i);
  assert.match(S.SALES_PLAYBOOK, /Never list products as text/i);
  assert.ok(S.SALES_PLAYBOOK.length <= 1400, `playbook grew to ${S.SALES_PLAYBOOK.length} chars`);
});

const SEVEN = "Merino Roll Neck, Lambswool V-Neck, Shawl Collar Cardigan, Thermal Henley, "
  + "Corduroy Shirt, Fair Isle Crew Sweater, Quilted Gilet — Olive";

test("five photos go out, and the rest are offered rather than dumped", async () => {
  const session = { state: "sales", vars: {} };
  const replies = await turn(`Here are some ideas: ${SEVEN}.`, "show me warm things", session);
  assert.equal(media(replies).length, 5, "a customer gets five photos at most");
  assert.equal(session.salesPhotoQueue.length, 2, "the rest wait in the session");
  assert.match(replies.join("\n"), /Want to see the other 2\?/);
});

test("saying yes sends the rest without asking the model again", async () => {
  const session = { state: "sales", vars: {} };
  await turn(`Here are some ideas: ${SEVEN}.`, "show me warm things", session);
  // No fetch stub this time: reaching the model at all would throw.
  const replies = await handleMessage(flow(), "yes", session);
  assert.equal(media(replies).length, 2);
  assert.equal(session.salesPhotoQueue, undefined, "the queue is spent");
  assert.doesNotMatch(replies.join("\n"), /Want to see the other/);
});

test("a queue does not swallow a real question", async () => {
  const session = { state: "sales", vars: {} };
  await turn(`Here are some ideas: ${SEVEN}.`, "show me warm things", session);
  const replies = await turn("The Thermal Henley is ₹1,599.", "how much is the henley?", session);
  assert.equal(session.salesPhotoQueue, undefined, "asking something else clears the queue");
  assert.match(replies.join("\n"), /Thermal Henley/);
});

test("a reply naming five or fewer offers nothing extra", async () => {
  const session = { state: "sales", vars: {} };
  const replies = await turn("Try the Fair Isle Crew Sweater.", "ideas?", session);
  assert.equal(media(replies).length, 1);
  assert.equal(session.salesPhotoQueue, undefined);
  assert.doesNotMatch(replies.join("\n"), /Want to see the other/);
});

test("double asterisks become WhatsApp's single asterisk", async () => {
  const replies = await turn("### Before I pick\n**What is his budget**, roughly?");
  const text = replies.join("\n");
  assert.doesNotMatch(text, /\*\*/, "WhatsApp renders ** literally");
  assert.match(text, /\*What is his budget\*/);
  assert.doesNotMatch(text, /#/, "a heading would show its hashes");
  assert.match(text, /Before I pick/, "the heading's words stay");
});

test("what it says comes first, then the cards, with nothing in between", async () => {
  const replies = await turn("Two ideas for him:\n"
    + "1. *Quilted Gilet — Olive* · ₹3,499 — easy over a sweater.\n"
    + "2. *Fair Isle Crew Sweater* · ₹2,699 — survives January.\n"
    + "Tell me his size and I will narrow it down.");
  const shape = replies.map((reply) =>
    reply.startsWith(`${CTRL}MEDIA:`) ? "card" : reply.startsWith(MENU) ? "button" : "text");
  assert.deepEqual(shape, ["text", "card", "button", "card", "button"],
    "one message of chat, then products — never chat between products");
  assert.match(replies[0], /Two ideas for him/);
  assert.match(replies[0], /Tell me his size/, "its whole message stays together");
});

test("a card carries the product's own words, not the model's", async () => {
  const replies = await turn("The Fair Isle Crew Sweater is lovely.");
  const caption = media(replies)[0].caption;
  assert.match(caption, /^🛍️ Fair Isle Crew Sweater\nPrice: ₹2699\nSpecs: Lambswool · Navy · S–XXL$/);
});

test("cards follow the order the reply names them, not the catalogue's", async () => {
  const replies = await turn("Start with the Corduroy Shirt, then the Fair Isle Crew Sweater.");
  assert.deepEqual(media(replies).map(cardName), ["Corduroy Shirt", "Fair Isle Crew Sweater"]);
});

test("a card already sent is not sent again unless the customer asks for it", async () => {
  const session = { state: "sales", vars: {} };
  await turn("The Fair Isle Crew Sweater is lovely.", "ideas?", session);
  const again = await turn("The Fair Isle Crew Sweater is still my pick.", "and for his birthday?", session);
  assert.deepEqual(media(again), [], "the same card twice is noise");
  const asked = await turn("The Fair Isle Crew Sweater is lovely.", "show me the fair isle crew sweater again", session);
  assert.equal(media(asked).length, 1, "asking for it brings it back");
});

test("the follow-up question follows the bot's language", async () => {
  const japanese = { ...flow(), language: "ja" };
  const session = { state: "sales", vars: {} };
  const realFetch = global.fetch;
  const realKey = process.env.SARVAM_API_KEY;
  process.env.SARVAM_API_KEY = "test-key";
  global.fetch = async () => ({ ok: true, status: 200,
    json: async () => ({ choices: [{ message: { content: `Ideas: ${SEVEN}.` } }] }) });
  try {
    const replies = await handleMessage(japanese, "warm things", session);
    assert.match(replies.join("\n"), /残りの 2 点/);
  } finally {
    global.fetch = realFetch;
    if (realKey === undefined) delete process.env.SARVAM_API_KEY; else process.env.SARVAM_API_KEY = realKey;
  }
});

/** Runs a turn and returns the system prompt the employee was given. */
async function systemPromptFor(session, text, reply = "Noted.") {
  const realFetch = global.fetch;
  process.env.SARVAM_API_KEY = "test-key";
  let seen = "";
  global.fetch = async (url, options) => {
    seen = JSON.parse(options.body).messages[0].content;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: reply } }] }) };
  };
  try { await handleMessage(flow(), text, session); } finally { global.fetch = realFetch; }
  return seen;
}

/** The product a card is for, from the first line of its caption. */
const cardName = (photo) => photo.caption.split("\n")[0].replace(/^🛍️\s*/, "");
const menus = (replies) => replies
  .filter((reply) => reply.startsWith(MENU))
  .map((reply) => JSON.parse(reply.slice(MENU.length)));

test("every product photo arrives with a button carrying its own id", async () => {
  // "Add to Cart 2" asked the customer to count cards and then to remember the
  // count later, when the number means nothing. The label reads the same on
  // every card now; the id behind it is what says which product, and it is
  // never shown.
  const replies = await turn("The Fair Isle Crew Sweater and the Quilted Gilet — Olive both work.");
  assert.equal(media(replies).length, 2);
  const all = menus(replies);
  assert.deepEqual(all.map((menu) => menu.options[0]), ["Add to Cart", "Add to Cart"]);
  const ids = all.map((menu) => menu.optionIds[0]);
  assert.equal(new Set(ids).size, 2, "two products must not share an id");
  for (const id of ids) assert.match(id, /^cart:/);
});

test("a product with no price gets a photo but no button to buy it", async () => {
  const replies = await turn("Have a look at the Mystery Knit.");
  assert.equal(media(replies).length, 1);
  assert.deepEqual(menus(replies), [], "nothing should be addable without a price");
});

test("tapping the button adds that exact product to the cart", async () => {
  const session = { state: "sales", vars: {} };
  await turn("The Fair Isle Crew Sweater and the Quilted Gilet — Olive both work.", "ideas?", session);
  const replies = await turn("In the bag. What size is he?", "Add to Cart 2", session);
  assert.equal(session.aiEmployeeCart.length, 1);
  assert.deepEqual(
    { name: session.aiEmployeeCart[0].name, price: session.aiEmployeeCart[0].price, quantity: session.aiEmployeeCart[0].quantity },
    { name: "Quilted Gilet — Olive", price: 3499, quantity: 1 });
  // the employee answers, not a canned menu
  assert.match(replies.join("\n"), /In the bag/);
  assert.deepEqual(menus(replies), []);
});

test("the employee is told what was added, and reads the cart from the engine", async () => {
  const session = { state: "sales", vars: {} };
  await turn("The Fair Isle Crew Sweater is lovely.", "ideas?", session);
  const prompt = await systemPromptFor(session, "Add to Cart 1");
  assert.match(prompt, /THEIR CART RIGHT NOW/);
  assert.match(prompt, /1 × Fair Isle Crew Sweater · ₹2699/);
  assert.match(prompt, /Total: ₹2699\.00/);
  assert.match(prompt, /never state a cart from memory/);
});

test("asking for it by name adds it too", async () => {
  const session = { state: "sales", vars: {} };
  await turn("The Fair Isle Crew Sweater and the Quilted Gilet — Olive both work.", "ideas?", session);
  await turn("Added.", "add the quilted gilet please", session);
  assert.equal(session.aiEmployeeCart[0].name, "Quilted Gilet — Olive");
});

test("merely naming a product is not an instruction to buy it", async () => {
  const session = { state: "sales", vars: {} };
  await turn("The Fair Isle Crew Sweater and the Quilted Gilet — Olive both work.", "ideas?", session);
  await turn("Is the quilted gilet warm enough for December?", "Is the quilted gilet warm enough for December?", session);
  assert.equal(session.aiEmployeeCart, undefined, "a question must not fill the cart");
});

test("tapping it twice raises the quantity instead of duplicating the line", async () => {
  const session = { state: "sales", vars: {} };
  await turn("The Fair Isle Crew Sweater is lovely.", "ideas?", session);
  await handleMessage(flow(), "Add to Cart 1", session);
  await turn("The Fair Isle Crew Sweater is lovely.", "again please", session);
  await handleMessage(flow(), "Add to Cart 1", session);
  assert.equal(session.aiEmployeeCart.length, 1);
  assert.equal(session.aiEmployeeCart[0].quantity, 2);
});

test("asking for the cart does not hand the conversation to a block", async () => {
  const session = { state: "sales", vars: {} };
  await turn("The Fair Isle Crew Sweater is lovely.", "ideas?", session);
  await turn("In the bag.", "Add to Cart 1", session);
  const replies = await turn("You have the Fair Isle Crew Sweater, ₹2,699 in total.", "View cart", session);
  assert.notEqual(session.state, "mini_cart|cart|action", "the Cart block must not take over");
  assert.equal(session.state, "sales", "the employee is still the one talking");
  assert.match(replies.join("\n"), /Fair Isle Crew Sweater/);
});

test("checking out with an empty cart is something the employee is told, not hidden", async () => {
  const session = { state: "sales", vars: {} };
  const prompt = await systemPromptFor(session, "i wanna checkout");
  assert.match(prompt, /THEIR CART IS EMPTY/);
  assert.equal(session.state, "sales");
});

test("what the customer asked about reaches the employee, not just a sample", async () => {
  // One department, shirts at the back of it — exactly where a real rail puts them.
  const nodes = [{ type: "store_catalog", config: { currency: "₹", products: [
    ...Array.from({ length: 12 }, (_, i) => ({
      name: `Knit Jumper ${i + 1}`, price: 2000 + i, stock: 5, specifications: "Lambswool · S–XXL" })),
    { name: "Oxford Shirt — White", price: 1899, stock: 30, specifications: "Cotton · S–XXL" },
    { name: "Corduroy Shirt — Rust", price: 2499, stock: 14, specifications: "Corduroy · S–XXL" },
  ] } }];
  const sample = S.buildSalesContext(nodes);
  assert.doesNotMatch(sample, /Corduroy Shirt/, "with no question, the shirts are past the budget");

  const asked = S.buildSalesContext(nodes, { query: "can you show me some shirts for my dad" });
  assert.match(asked, /WHAT THEY ASKED ABOUT/);
  assert.match(asked, /Oxford Shirt — White · ₹1899/);
  assert.match(asked, /Corduroy Shirt — Rust · ₹2499/);
  assert.ok(asked.length <= 2000, `context is ${asked.length} chars`);
});

test("a question about nothing in the catalogue adds nothing", () => {
  const nodes = [{ type: "store_catalog", config: { currency: "₹", products: [
    { name: "Oxford Shirt — White", price: 1899, specifications: "Cotton" } ] } }];
  const asked = S.buildSalesContext(nodes, { query: "do you do dry cleaning" });
  assert.doesNotMatch(asked, /WHAT THEY ASKED ABOUT/);
});

test("deciding whether to trouble the owner stays strict", () => {
  const nodes = [{ type: "store_catalog", config: { currency: "₹", products: [
    { name: "Classic Watch", price: 1999, specifications: "Steel case", stock: 3 },
    { name: "Sport Watch", price: 2499, specifications: "Silicone strap" },
  ] } }];
  assert.equal(S.searchCatalog(nodes, "do you sell watch accessories elsewhere").length, 0);
  assert.ok(S.searchCatalog(nodes, "classic watch stock").length, "a real product question still answers itself");
});

test("wanting to check out is recognised however they say it", async () => {
  for (const said of ["i wanna checkout", "can i view my cart", "place the order", "checkout"]) {
    const session = { state: "sales", vars: {}, aiEmployeeCart: [
      { key: "shop:0", name: "Fair Isle Crew Sweater", price: 2699, quantity: 1, currency: "₹" }] };
    const prompt = await systemPromptFor(session, said);
    assert.match(prompt, /THEY WANT TO CHECK OUT/, `"${said}" should read as checkout`);
    assert.match(prompt, /Total: ₹2699\.00/);
    assert.match(prompt, /Order received/, "the Cart block's own words are data for the employee");
    assert.notEqual(session.state, "mini_cart|cart|action");
  }
});

test("a button scrolled back to still buys the product it belonged to", async () => {
  const session = { state: "sales", vars: {} };
  const first = await turn("Three shirts: Fair Isle Crew Sweater, Quilted Gilet — Olive, Corduroy Shirt.", "shirts?", session);
  const secondId = menus(first)[1].optionIds[0];
  // A later message offers another product; the older ids keep their meaning.
  await turn("The Merino Roll Neck is lovely too.", "anything warmer?", session);
  await turn("Added.", secondId, session);
  assert.equal(session.aiEmployeeCart[0].name, "Quilted Gilet — Olive");
});

test("a numbered button from an older conversation is still answered", async () => {
  // Sessions offered the old labels before this changed; a tap on one of those
  // must not come back as an unrecognised message.
  const session = { state: "sales", vars: {} };
  await turn("Two: Fair Isle Crew Sweater and Quilted Gilet — Olive.", "shirts?", session);
  await turn("Added.", "Add to Cart 2", session);
  assert.equal(session.aiEmployeeCart[0].name, "Quilted Gilet — Olive");
});

test("products whose names start alike still get different ids", async () => {
  const replies = await turn("Both the Merino Turtleneck — Berry and the Merino Roll Neck — Charcoal.");
  const all = menus(replies);
  const ids = all.map((menu) => menu.optionIds[0]);
  assert.equal(new Set(ids).size, ids.length, "names that look alike must not collide");
  // The title has twenty characters on WhatsApp and no identity to carry.
  for (const menu of all) assert.ok(menu.options[0].length <= 20);
});

test("a sentence that merely mentions a cart is not a checkout", async () => {
  const session = { state: "sales", vars: {} };
  const replies = await turn("It would fit in a shopping bag, yes.",
    "does the throw blanket fit in a cart or do I need a bag", session);
  assert.notEqual(session.state, "mini_cart|cart|action");
  assert.match(replies.join("\n"), /fit in a shopping bag/);
});

test("the employee's basket is its own, not the Store Catalog's", async () => {
  // Both used to write the same session key, so a customer who browsed a Store
  // Catalog block found items in the employee's cart that they had never
  // mentioned to it, and a Cart block opened mid-conversation showed things the
  // employee had put there.
  const session = { state: "sales", vars: {}, miniStoreCart: [{ key: "from-a-block", name: "Something else", price: 100, quantity: 1 }] };
  await turn("The Fair Isle Crew Sweater is lovely.", "ideas?", session);
  await handleMessage(flow(), "Add to Cart 1", session);

  assert.equal(session.aiEmployeeCart.length, 1, "the employee holds exactly what it was asked for");
  assert.match(session.aiEmployeeCart[0].name, /Fair Isle Crew Sweater/);
  // The block's basket is left exactly as it was found.
  assert.equal(session.miniStoreCart.length, 1);
  assert.equal(session.miniStoreCart[0].key, "from-a-block");
});

test("a conversation that buys nothing leaves no basket behind", async () => {
  const session = { state: "sales", vars: {} };
  await turn("Happy to help.", "what are your hours?", session);
  assert.equal(session.aiEmployeeCart, undefined);
  assert.equal(session.miniStoreCart, undefined);
});
