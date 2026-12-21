"use strict";

// One product, one card, everywhere.
//
// The Store Catalog block and the AI Sales Employee were each drawing their own: one
// with a labelled block of details, the other with a one-line caption and a sentence
// underneath it. The same shop looked like two shops depending on which half of it a
// customer was talking to, and the salesperson's version put chat text between the
// products. A card is a card: the photograph, what it is, what it costs, and the one
// button that buys it.

const CTRL = "\u0000";
const MENU_MARK = "\u2063MENU:";

const clean = (value) => String(value == null ? "" : value).trim();

/**
 * The card's words. Price and stock are quoted exactly as the owner typed them —
 * nothing here rounds, reformats or guesses at a number.
 */
function cardCaption(product, { currency = "₹" } = {}) {
  const price = clean(product.price);
  const stock = clean(product.stock);
  return [
    `🛍️ ${clean(product.name) || "Product"}`,
    price ? `Price: ${/^[₹$€£]/.test(price) ? price : currency + price}` : "",
    clean(product.specifications) ? `Specs: ${clean(product.specifications)}` : "",
    clean(product.description),
    stock ? `In stock: ${stock}` : "",
  ].filter(Boolean).join("\n");
}

/**
 * The messages that make up one card: the photograph with everything written under
 * it, then the button that adds it. A product with no photo puts its words in the
 * button's own message instead, so nothing is lost and the shape still holds.
 *
 * `buttonLabel` is null for a product that cannot be bought — no price, no button.
 */
function productCard(product, { currency = "₹", buttonLabel = "Add to Cart", prompt = "Add this product to your cart?" } = {}) {
  const caption = cardCaption(product, { currency });
  const image = clean(product.image);
  const hasImage = /^https:\/\//i.test(image);
  const messages = [];
  if (hasImage) messages.push(`${CTRL}MEDIA:${JSON.stringify({ mediaType: "image", url: image, caption })}`);
  if (buttonLabel) {
    messages.push(`${MENU_MARK}${JSON.stringify({ prompt: hasImage ? prompt : caption, options: [buttonLabel] })}`);
  } else if (!hasImage) {
    messages.push(caption);
  }
  return messages;
}

const BUTTON_LIMIT = 20;   // WhatsApp reply buttons are 20 characters

/**
 * A button label per product, naming the product rather than numbering it.
 *
 * "Add to Cart 2" asks the customer to count cards and remember which one they
 * were looking at; three messages later, number 2 means nothing at all. The
 * name is what they actually read. It rarely fits in twenty characters, so each
 * label carries the shortest opening words that tell that product apart from
 * the others on offer -- "Add Trailhead", "Add Pacer" -- and falls back to a
 * truncation when even the full name collides.
 */
function cartButtonLabels(products) {
  const names = (Array.isArray(products) ? products : []).map((p) => clean(p && p.name));
  return names.map((name, index) => {
    if (!name) return "";
    const words = name.split(/\s+/);
    for (let take = 1; take <= words.length; take++) {
      const prefix = words.slice(0, take).join(" ");
      const label = ("Add " + prefix).slice(0, BUTTON_LIMIT).trim();
      const clashes = names.some((other, i) =>
        i !== index && other && ("Add " + other.split(/\s+/).slice(0, take).join(" ")).slice(0, BUTTON_LIMIT).trim() === label);
      if (!clashes) return label;
    }
    // Every word shared with another product: fall back to telling them apart by
    // position, which is still better than numbering all of them.
    return ("Add " + name).slice(0, BUTTON_LIMIT - 2).trim() + " " + (index + 1);
  });
}

const CARDS_MARK = "__FLOWBOT_PRODUCT_CARDS__:";

/**
 * One product card, wherever a product appears and whoever is looking.
 *
 * The simulator can draw a real card -- photograph across the top, the words
 * under it, and the button that buys it inside the same box. WhatsApp cannot,
 * so there it stays the card this file has always sent: the photo with its
 * caption, then the button in its own message. Same products, same labels, same
 * cart; only the drawing differs, and only because one medium can and the other
 * cannot.
 *
 * Every caller goes through here so a shop does not look like two shops
 * depending on which block the customer happened to reach.
 */
function pushProductCards(out, products, { currency = "₹", label = (i) => `Add to Cart ${i + 1}`, simulator = false } = {}) {
  const list = (Array.isArray(products) ? products : []).filter(Boolean);
  if (!list.length) return;
  const labelFor = (product, index) => (product.price == null || clean(product.price) === "" ? "" : label(index));

  if (simulator) {
    out.push(CARDS_MARK + JSON.stringify(list.map((product, index) => ({
      id: product.key || "card-" + index,
      title: clean(product.name) || "Product",
      image: clean(product.image),
      description: [clean(product.specifications), clean(product.description)].filter(Boolean).join(" · "),
      variants: labelFor(product, index) ? [{ price: clean(product.price), currencyCode: product.currency || currency }] : [],
      buttonLabel: labelFor(product, index),
    }))));
    return;
  }

  list.forEach((product, index) => {
    out.push(...productCard(product, {
      currency: product.currency || currency,
      buttonLabel: labelFor(product, index) || null,
    }));
  });
}

module.exports = { productCard, cardCaption, pushProductCards, cartButtonLabels, CARDS_MARK };
