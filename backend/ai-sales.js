"use strict";

// The selling layer for the AI Sales Employee block.
//
// Built from what the research actually found, not from sales-floor folklore:
//
//   Rackham's analysis of 35,000 calls (SPIN Selling) — top performers ask about the
//   customer's situation and problem before saying anything about the product, and ask
//   roughly four times as many implication questions as average performers. Aggressive
//   closing lifts small impulse sales and measurably hurts considered ones.
//
//   Cialdini's influence principles — reciprocity, social proof, authority, liking,
//   commitment, scarcity — are descriptions of how people decide, not licence to
//   fabricate the inputs. Every one of them inverts into damage when the underlying
//   fact is invented, which is why each instruction below is tied to something real.
//
// On urgency specifically: claiming stock is lower than it is, or inventing a deadline,
// is "false urgency" — named as a prohibited dark pattern in India's CCPA Guidelines
// for Prevention and Regulation of Dark Patterns, 2023, and an unfair trade practice
// under the Consumer Protection Act, 2019. The liability lands on the business running
// the bot. So this employee may press hard on urgency that is true — a real deadline,
// a real stock count, a slot that is genuinely filling — and may never manufacture one.

// Written tight on purpose: this rides on every single message, so each line has to
// earn its tokens. The reasoning behind the rules lives in the comment above, where it
// costs nothing. ~200 tokens, against ~490 for the first draft that said the same things
// in prose.
const SALES_PLAYBOOK = [
  "YOU SELL. Understand first, recommend, then ask for the sale.",
  "- Ask about their situation and the problem behind it before naming a product.",
  "  Name what it is costing them — that moves people, feature lists do not.",
  "- One question per message. Recommend one thing, not the catalogue.",
  "- Take the initiative: propose the next step or the add-on.",
  "- An objection is information: ask what is behind it, answer, move on.",
  "  Price objections are usually value or trust objections.",
  "- Once it fits, ask for the sale plainly. Then stop pushing.",
  "- Sent a photo and asked for something like it? Match its type, colour, material,",
  "  style and price band against what you sell. Name the closest one or two and say",
  "  what matches and what differs. If nothing is close, say so and ask one question",
  "  that narrows it. Never claim to stock something you cannot see in your list.",
  "Never list products as text — name up to five; photos are attached for you, so",
  "never paste an image link. More than five? Ask before showing the rest.",
  "NEVER invent a price, discount, stock level, delivery time, deadline, review or",
  "rating. Never say stock is low or an offer ends unless that fact is written in your",
  "business information — invented urgency is illegal and customers check.",
  "When urgency is real (a stated stock count, a dated offer, a filling slot), say the",
  "real number and why it matters. If you do not know, offer to find out.",
].join("\n");

// What a salesperson needs out of a photo is not a description of the scene — it is
// the handful of attributes that decide whether anything in the catalogue is close.
const SALES_IMAGE_TASK = [
  "Identify the product in this photo for a salesperson who must match it to a catalogue.",
  "Give: what the item is, its colour, material, style, any visible brand or model text,",
  "size or quantity if shown, and roughly what price band it looks like.",
  "If it is not a product — a screenshot, a receipt, a damaged item, a person — say what",
  "it actually is instead. Never guess a brand or a model number you cannot read.",
].join(" ");

const clip = (value, max) => {
  const text = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
};

// Every block that holds products the employee may sell. The Showcase was
// missing, so products put on the canvas in the newest of these blocks were the
// one kind the salesperson could not see.
const CATALOG_TYPES = new Set(["store_catalog", "catalog", "product_card", "product_search", "product_showcase"]);

/**
 * What this bot actually sells, read off the canvas rather than asked for twice.
 *
 * Only facts the owner put in a block reach the prompt — which is what keeps the
 * urgency rules above enforceable: the employee can only cite a stock count or a
 * price that exists here.
 */
function formatCatalog(nodes, { maxItems = 14, maxChars = 900, exclude = [] } = {}) {
  const skip = new Set(exclude);
  const groups = [];
  for (const node of nodes || []) {
    if (!node || !CATALOG_TYPES.has(node.type)) continue;
    const items = [];
    groups.push(items);
    const c = node.config || {};
    const currency = String(c.currency || "").trim();
    const price = (value) => {
      const text = clip(value, 24);
      if (!text) return "";
      return currency && !/[₹$€£]/.test(text) ? `${currency}${text}` : text;
    };
    if (node.type === "product_card") {
      items.push([clip(c.name, 48), price(c.price), clip(c.description, 60)].filter(Boolean).join(" · "));
      continue;
    }
    for (const product of [...(c.products || []), ...(c.items || [])]) {
      if (!product) continue;
      const parts = [
        clip(product.name, 48),
        price(product.price),
        clip(product.specifications || product.description, 60),
      ];
      // Stock is the one fact that licenses urgency, so it is carried through verbatim.
      if (product.stock != null && String(product.stock).trim() !== "") parts.push(`stock: ${clip(product.stock, 12)}`);
      const line = parts.filter(Boolean).join(" · ");
      if (line) items.push(line);
    }
  }
  // Take one from each block in turn. A shop with a block per department would
  // otherwise spend the whole budget inside the first one, and a customer asking
  // for menswear would be answered from a list that is entirely womenswear.
  const items = [];
  for (let depth = 0; groups.some((group) => group.length > depth); depth++) {
    for (const group of groups) if (group[depth] && !skip.has(group[depth])) items.push(group[depth]);
  }
  if (!items.length) return "";
  const header = "WHAT YOU SELL (the only products, prices and stock you may quote):";
  const lines = [header];
  let used = header.length;
  let shown = 0;
  // Cut between products, never through one: half a line reads as a real product with
  // a mangled price, and the block's whole promise is that it quotes only what it was
  // given. What did not fit is announced, so it asks instead of claiming that is all.
  for (const item of items.slice(0, maxItems)) {
    const line = `- ${item}`;
    if (used + line.length + 1 > maxChars) break;
    lines.push(line);
    used += line.length + 1;
    shown++;
  }
  if (!shown) return "";
  const hidden = items.length - shown;
  if (hidden > 0) {
    const note = `…and ${hidden} more — ask the customer to narrow it down.`;
    if (used + note.length + 1 > maxChars) lines.pop();   // trade the last product for the warning
    lines.push(note);
  }
  return lines.join("\n");
}

/**
 * Catalogue lines matching a customer's question.
 *
 * The catalogue reaches the model through the selling layer, not through the knowledge
 * search — so without this, "how many Classic Watches are left?" was answered perfectly
 * from the catalogue and queued for the owner as unanswered at the same time. The
 * Learning Center filled with questions the employee had already handled.
 */
// Words that say nothing about a product. "Can you show me some shirts for my dad"
// is a question about shirts; everything else in it is grammar.
const SEARCH_NOISE = new Set([
  "can", "you", "your", "our", "the", "and", "for", "with", "that", "this", "there",
  "have", "has", "any", "some", "something", "anything", "show", "see", "look",
  "looking", "find", "get", "give", "tell", "want", "need", "like", "would", "could",
  "please", "about", "from", "what", "which", "who", "how", "are", "its", "they",
  "sell", "sells", "selling", "stock", "available", "there",
  "them", "him", "her", "his", "she", "mine", "ours", "yours", "more", "most", "very",
  "just", "also", "but", "not", "one", "two", "all", "men", "women", "mens", "womens",
  // who it is for, and how much — true of the shopper, not of any product
  "dad", "dads", "father", "mum", "mom", "mother", "papa", "wife", "husband", "son",
  "daughter", "brother", "sister", "friend", "gift", "gifts", "present", "christmas",
  "xmas", "budget", "under", "over", "around", "rupees", "something",
]);

/** "shirts" and "boxes" should find "Shirt" and "Box". */
function searchForms(word) {
  const forms = [word];
  if (word.length > 4 && word.endsWith("es")) forms.push(word.slice(0, -2));
  if (word.length > 3 && word.endsWith("s")) forms.push(word.slice(0, -1));
  return forms;
}

/**
 * Catalogue lines matching a customer's question.
 *
 * Strict by default, which is what deciding whether to trouble the owner needs: two
 * matching words, so "do you sell watch accessories elsewhere" does not get answered
 * by a catalogue full of watches.
 *
 * `broad` is for feeding the employee its own range, where missing a product is the
 * expensive mistake — "can you show me some shirts" should find the shirts. One word
 * counts there if it is what the thing is called, and only the best-matching tier
 * comes back, so "sweater november" returns November rather than every sweater.
 */
function searchCatalog(nodes, query, { maxHits = 4, broad = false } = {}) {
  const text = String(query || "").toLowerCase();
  const all = text.match(/[a-z0-9]{3,}/g) || [];
  const words = all.filter((word) => !SEARCH_NOISE.has(word));
  if (!words.length) return [];
  const lines = formatCatalog(nodes, { maxItems: 500, maxChars: 60000 }).split("\n").slice(1);
  const scored = [];
  for (const line of lines) {
    if (line.startsWith("…")) continue;
    const haystack = line.toLowerCase();
    const name = haystack.split(" · ")[0];
    const matched = words.filter((word) => searchForms(word).some((form) => haystack.includes(form))).length;
    if (!matched) continue;
    const named = words.some((word) => searchForms(word).some((form) => name.includes(form)));
    const enough = broad ? (matched >= 2 || named) : (matched >= 2 || words.length === 1);
    if (enough) scored.push({ line: line.replace(/^- /, ""), matched });
  }
  if (!scored.length) return [];
  if (broad) {
    const best = Math.max(...scored.map((hit) => hit.matched));
    return scored.filter((hit) => hit.matched === best).slice(0, maxHits).map((hit) => hit.line);
  }
  return scored.slice(0, maxHits).map((hit) => hit.line);
}


/**
 * The products a reply actually names, so the engine can attach their photos.
 *
 * The model never gets to write an image URL — it would invent one. It names
 * products, and the catalogue it was given says what those look like. Everything
 * it named comes back; the caller decides how many go out this turn.
 */
function productImages(nodes, text, { max = 5 } = {}) {
  const haystack = normalizeForMatch(text);
  if (!haystack) return [];
  const found = [];
  const seen = new Set();
  for (const node of nodes || []) {
    if (!node || !CATALOG_TYPES.has(node.type)) continue;
    const c = node.config || {};
    const currency = String(c.currency || "₹").trim();
    const list = node.type === "product_card" ? [c] : [...(c.products || []), ...(c.items || [])];
    for (const [index, product] of list.entries()) {
      const name = String(product?.name || "").trim();
      const image = String(product?.image || "").trim();
      if (!name || !/^https:\/\//i.test(image) || seen.has(image)) continue;
      // Match on the name as written, and on the part before a colour suffix:
      // a reply saying "the Quilted Gilet" still means "Quilted Gilet — Olive".
      const base = name.split(/[—–-]/)[0].trim();
      const candidates = [name, base.split(/\s+/).length >= 2 ? base : ""].filter((value) => value.length >= 8);
      const at = candidates
        .map((value) => haystack.indexOf(normalizeForMatch(value)))
        .filter((position) => position >= 0)
        .sort((a, b) => a - b)[0];
      if (at === undefined) continue;
      seen.add(image);
      const price = Number(product.price);
      found.push({
        at,
        name,
        image,
        // The same key the Store Catalog block uses, so a product added from a
        // sales chat and one added from the mini-store land in the same cart line.
        key: `${node.id}:${index}`,
        price: Number.isFinite(price) ? price : null,
        currency: currency || "₹",
        specifications: String(product.specifications || ""),
        description: String(product.description || ""),
        caption: [name, product.price != null && String(product.price).trim() ? `${currency}${String(product.price).trim()}` : "",
          clip(product.specifications || product.description, 90)].filter(Boolean).join(" · "),
      });
    }
  }
  // Catalogue order is an accident of how the owner typed their blocks. The customer
  // is reading a reply, so the cards follow the reply.
  found.sort((a, b) => a.at - b.at);
  return max ? found.slice(0, max) : found;
}

/** Does this text name that product, allowing for punctuation and a colour suffix? */
function mentions(text, name) {
  const haystack = normalizeForMatch(text);
  const full = String(name || "").trim();
  const base = full.split(/[—–-]/)[0].trim();
  return [full, base.split(/\s+/).length >= 2 ? base : ""]
    .filter((value) => value.length >= 8)
    .some((value) => haystack.includes(normalizeForMatch(value)));
}

/** Punctuation and spacing vary between the catalogue and a model's prose. */
function normalizeForMatch(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}




/**
 * The cart, written out for the employee to read aloud.
 *
 * The engine owns what is in it; the employee owns what is said about it. Without
 * this the two drift apart — a customer was told both shirts were in their bag when
 * only one ever made it there.
 */
function formatCart(cart, { checkingOut = false, checkoutMessage = "", maxChars = 1400 } = {}) {
  const lines = (Array.isArray(cart) ? cart : []).filter((item) => item && item.name);
  if (!lines.length) {
    // An empty cart has to be stated, not left unsaid. Saying nothing reads as "no
    // information about the cart", and the employee then fills the gap from memory --
    // which, for a returning customer, still describes last week's order. It replies
    // "you already have that one" to someone whose cart is empty, adds nothing, and
    // every item they ask for afterwards is lost the same way.
    return checkingOut
      ? "THEY WANT TO CHECK OUT BUT THEIR CART IS EMPTY. Say so plainly and offer to help them pick something."
      : "THEIR CART IS EMPTY RIGHT NOW. Anything remembered from an earlier conversation is "
        + "a past order, not this cart. To put something in it you must use salesAction.add; "
        + "saying it is added does not add it.";
  }
  const currency = lines[0].currency || "₹";
  const total = lines.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0);
  const body = lines.map((item) =>
    `- ${item.quantity || 1} × ${clip(item.name, 48)} · ${item.currency || currency}${Number(item.price) || 0}`);
  const head = checkingOut
    ? "THEY WANT TO CHECK OUT. This is their cart — confirm the order with exactly this total:"
    : "THEIR CART RIGHT NOW (read it from here; never state a cart from memory):";
  const totalLine = `Total: ${currency}${total.toFixed(2)}`;
  const tail = checkingOut && String(checkoutMessage || "").trim()
    ? [`What happens next, in your own words: ${clip(checkoutMessage, 160)}`] : [];

  // The cart is the one thing in this prompt the employee is forbidden to recall from
  // memory, so whatever is cut here it simply does not know. A flat slice of the joined
  // text used to cut the newest lines off a long cart and then eat the total itself --
  // at ten items the model was being told to confirm "exactly this total" with the
  // number missing. Lines go before the total does, and never silently.
  const fixed = [head, totalLine, ...tail].join("\n").length + 1;
  const room = Math.max(0, maxChars - fixed);
  const kept = [];
  let used = 0, dropped = 0;
  for (const line of body) {
    if (used + line.length + 1 <= room) { kept.push(line); used += line.length + 1; }
    else dropped++;
  }
  if (dropped) kept.push(`- …and ${dropped} more item${dropped === 1 ? "" : "s"} in the cart — ask before listing them.`);
  return [head, ...kept, totalLine, ...tail].join("\n");
}


// What the employee is allowed to do, rather than only say. It names products; the
// catalogue supplies every price, and the engine does the arithmetic — a shop where
// the model could invent a total is a shop that overcharges someone eventually.
const SALES_ACTION_RULES =
  'SALES TOOL: salesAction is null, or {show: [product names], add: [{product, quantity}], '
  + 'remove: [product names], checkout: true}. Use exact names from your catalogue — anything '
  + 'else is dropped. show sends their photographs and an add button, so name products there '
  + 'instead of listing them in reply. add when they say to add one; remove when they drop it; '
  + 'checkout only when they are ready to order, and never state a total yourself. '
  + 'The cart only changes through salesAction. Writing "added" in your reply adds nothing: '
  + 'the customer is then told an item is in a cart that does not contain it, and it is still '
  + 'missing when they check out. Every single time they ask for something, that turn carries '
  + 'an add — including the fifth and the tenth, and including when you have added things for '
  + 'them already in this same conversation.';

/** The catalogue entry a name refers to, or null. Prices only ever come from here. */
function resolveProduct(nodes, name) {
  const wanted = String(name || "").trim();
  if (wanted.length < 3) return null;
  const all = [];
  for (const node of nodes || []) {
    if (!node || !CATALOG_TYPES.has(node.type)) continue;
    const c = node.config || {};
    const currency = String(c.currency || "₹").trim() || "₹";
    const list = node.type === "product_card" ? [c] : [...(c.products || []), ...(c.items || [])];
    list.forEach((product, index) => {
      const label = String(product?.name || "").trim();
      if (!label) return;
      const price = Number(product?.price);
      all.push({
        key: `${node.id}:${index}`, name: label, price: Number.isFinite(price) ? price : null,
        currency, specifications: String(product?.specifications || ""),
        description: String(product?.description || ""), image: String(product?.image || ""),
        caption: [label, Number.isFinite(price) ? `${currency}${price}` : "",
          clip(product?.specifications || product?.description, 90)].filter(Boolean).join(" · "),
      });
    });
  }
  const exact = all.find((item) => normalizeForMatch(item.name) === normalizeForMatch(wanted));
  if (exact) return exact;
  // Longest name first, so "Wool Scarf" cannot win over "Tartan Wool Scarf — Red".
  return [...all].sort((a, b) => b.name.length - a.name.length)
    .find((item) => mentions(wanted, item.name) || mentions(item.name, wanted)) || null;
}

/**
 * Runs what the employee asked for against the catalogue and the cart it was given.
 * Pure: hands back a new cart rather than editing the session, so what the engine
 * stores is always something this function agreed to.
 */
function applySalesAction(nodes, cart, action, { maxShow = 20 } = {}) {
  // Copy the lines, not just the array. Sharing them meant the quantity bump below
  // landed on the caller's cart as well, so a result computed and then dropped still
  // charged the customer for it.
  const result = { cart: (Array.isArray(cart) ? cart : []).map((item) => ({ ...item })), show: [], checkout: false, unknown: [] };
  if (!action || typeof action !== "object" || Array.isArray(action)) return result;

  const resolve = (name) => {
    const product = resolveProduct(nodes, name);
    if (!product) result.unknown.push(String(name || "").slice(0, 60));
    return product;
  };

  for (const name of (Array.isArray(action.show) ? action.show : []).slice(0, maxShow)) {
    const product = resolve(name);
    if (product && product.image && !result.show.some((item) => item.key === product.key)) result.show.push(product);
  }

  // One action naming the same product twice is the model listing a single add
  // twice, not a customer asking for two: two of something is a quantity, and it
  // has a field. Honour the first entry and drop the repeat, or a customer who
  // tapped Add to Cart once is told they have two.
  const addedNow = new Set();
  for (const entry of (Array.isArray(action.add) ? action.add : []).slice(0, 20)) {
    const product = resolve(typeof entry === "string" ? entry : entry?.product);
    if (!product || product.price == null) continue;
    if (addedNow.has(product.key)) continue;
    addedNow.add(product.key);
    const quantity = Math.min(99, Math.max(1, Math.round(Number(typeof entry === "object" ? entry?.quantity : 1) || 1)));
    const line = result.cart.find((item) => item.key === product.key);
    if (line) line.quantity += quantity;
    else result.cart.push({ ...product, quantity });
  }

  for (const name of (Array.isArray(action.remove) ? action.remove : []).slice(0, 20)) {
    const product = resolve(name);
    if (product) result.cart = result.cart.filter((item) => item.key !== product.key);
  }

  result.checkout = action.checkout === true && result.cart.length > 0;
  return result;
}

/**
 * The catalogue products a customer plainly asked to add, for when the tool did not.
 *
 * salesAction is meant to own the cart, and usually does. But across a long conversation
 * the planner drops the action while still writing "Added, Lemon Tart" into the reply,
 * and the customer ends up at checkout without it. The engine can read "add the lemon
 * tart" against the catalogue perfectly well, so when the tool says nothing about a
 * product the customer named, the engine says it instead.
 *
 * Deliberately narrow: an explicit add phrasing, and a product named well enough for
 * mentions() to match it. Anything already added by the tool this turn is skipped, so
 * this can never double-add.
 */
const ASKED_TO_ADD = /\b(add|take|buy|order|put|include|i'?ll have|i'?ll take|give me)\b/i;
function addsCustomerAskedFor(nodes, text, { already = [] } = {}) {
  const said = String(text || "");
  if (!ASKED_TO_ADD.test(said)) return [];
  const skip = new Set(already);
  const seen = new Set();
  const found = [];
  for (const node of Array.isArray(nodes) ? nodes : []) {
    if (node?.type !== "store_catalog") continue;
    for (const product of node?.config?.products || []) {
      const name = String(product?.name || "").trim();
      if (name) found.push(name);
    }
  }
  // Longest name first, so "Butter Croissants (4)" wins over a shorter overlapping name.
  // A pack size in brackets is how the shop writes the name, not how a customer says
  // it: "Pistachio Baklava Box (9)" is asked for as "the pistachio baklava box".
  const asksFor = (name) => mentions(said, name)
    || mentions(said, name.replace(/\s*\([^)]*\)\s*/g, " ").trim());
  return found.sort((a, b) => b.length - a.length)
    .filter(asksFor)
    .map((name) => resolveProduct(nodes, name))
    .filter((product) => {
      if (!product || product.price == null) return false;
      if (skip.has(product.key) || seen.has(product.key)) return false;
      seen.add(product.key);
      return true;
    });
}

/** An order, as a flat record the owner can read in the Data tab. */
function orderRecord(cart) {
  const lines = (Array.isArray(cart) ? cart : []).filter((item) => item && item.name);
  if (!lines.length) return null;
  const currency = lines[0].currency || "₹";
  const total = lines.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0);
  return {
    order: lines.map((item) => `${item.quantity || 1} × ${item.name}`).join(", ").slice(0, 600),
    order_total: `${currency}${total.toFixed(2)}`,
    order_items: String(lines.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0)),
    order_placed_at: new Date().toISOString().slice(0, 16).replace("T", " "),
  };
}

/**
 * Drops catalogue image links a reply pasted as text. The photo is attached as media
 * right after, so the raw URL is noise at best and a wrong link at worst.
 */
function stripImageLinks(nodes, text) {
  let out = String(text || "");
  const hosts = new Set();
  for (const node of nodes || []) {
    if (!node || !CATALOG_TYPES.has(node.type)) continue;
    const c = node.config || {};
    const list = node.type === "product_card" ? [c] : [...(c.products || []), ...(c.items || [])];
    for (const product of list) {
      const image = String(product?.image || "").trim();
      const match = /^https:\/\/([^/]+)/i.exec(image);
      if (match) hosts.add(match[1].toLowerCase());
    }
  }
  if (!hosts.size) return out;
  out = out.replace(/https:\/\/([^\s)\]]+)/gi, (url, rest) => {
    const host = String(rest).split("/")[0].toLowerCase();
    return hosts.has(host) ? "" : url;
  });
  // tidy the punctuation the link left behind
  return out.replace(/[ \t]*[:·—-]?[ \t]*\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
}

/**
 * The whole selling layer for one turn. Capped: this rides on top of everything an
 * AI Employee already carries, and the block is meant to cost what that one costs.
 */
function buildSalesContext(nodes, { maxChars = 2000, query = "" } = {}) {
  let budget = Math.max(0, maxChars - SALES_PLAYBOOK.length - 2);
  const parts = [SALES_PLAYBOOK];

  // What they just asked about outranks a general sample. Without this the employee
  // only ever saw the handful of products that fitted the prompt, and told a customer
  // asking for shirts that there were none — in a shop with three.
  const hits = query ? searchCatalog(nodes, query, { maxHits: 6, broad: true }) : [];
  if (hits.length) {
    const header = "WHAT THEY ASKED ABOUT (from your catalogue):";
    const block = [header, ...hits.map((hit) => `- ${hit}`)].join("\n");
    if (block.length + 2 <= budget) {
      parts.push(block);
      budget -= block.length + 2;
    }
  }

  // The rest of the budget shows a spread of the range, skipping anything already above.
  const catalog = formatCatalog(nodes, { maxChars: budget, exclude: hits });
  if (catalog) parts.push(catalog);
  return parts.filter(Boolean).join("\n\n").slice(0, maxChars);
}

module.exports = { SALES_PLAYBOOK, addsCustomerAskedFor, SALES_IMAGE_TASK, formatCatalog, searchCatalog, productImages, mentions, formatCart, stripImageLinks, buildSalesContext,
  SALES_ACTION_RULES, resolveProduct, applySalesAction, orderRecord };
