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
function productCard(product, { currency = "₹", buttonLabel = "Add to Cart", prompt = "Add this product to your cart?", buttonId = "" } = {}) {
  const caption = cardCaption(product, { currency });
  const image = clean(product.image);
  const hasImage = /^https:\/\//i.test(image);
  const messages = [];
  if (hasImage) messages.push(`${CTRL}MEDIA:${JSON.stringify({ mediaType: "image", url: image, caption })}`);
  if (buttonLabel) {
    // Ids ride alongside the options rather than inside them. Eight provider
    // adapters read options as plain strings, and every one of them would have
    // rendered "[object Object]" at a customer; a parallel array is invisible to
    // the ones that do not look for it.
    messages.push(`${MENU_MARK}${JSON.stringify({
      prompt: hasImage ? prompt : caption,
      options: [buttonLabel],
      ...(buttonId ? { optionIds: [buttonId] } : {}),
    })}`);
  } else if (!hasImage) {
    messages.push(caption);
  }
  return messages;
}

// WhatsApp reply buttons carry a title the customer reads and an id they never
// see. Identity belongs in the id: a title has twenty characters and has to say
// something useful, and squeezing a product reference into it gave customers
// either a number that means nothing three messages later or a truncated name.
const cartActionId = (product, index) => "cart:" + String(product && product.key ? product.key : index);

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
function pushProductCards(out, products, { currency = "₹", label = () => "Add to Cart", simulator = false } = {}) {
  const list = (Array.isArray(products) ? products : []).filter(Boolean);
  if (!list.length) return;
  const labelFor = (product, index) => (product.price == null || clean(product.price) === "" ? "" : label(index));

  if (simulator) {
    out.push(CARDS_MARK + JSON.stringify(list.map((product, index) => ({
      id: product.key || "card-" + index,
      title: clean(product.name) || "Product",
      image: clean(product.image),
      description: [clean(product.specifications), clean(product.description)].filter(Boolean).join(" · "),
      // The price travels as itself. It used to ride inside a one-entry variants
      // array, the only shape the Shopify-flavoured card knew how to read a price
      // out of, and that drew an owner's product as "From 1299.00 ₹ · 1 variant" --
      // Shopify's words, and a rounding, for a shop that has neither.
      price: labelFor(product, index) ? clean(product.price) : "",
      currency: product.currency || currency,
      variants: [],
      buttonLabel: labelFor(product, index),
      buttonId: labelFor(product, index) ? cartActionId(product, index) : "",
    }))));
    return;
  }

  list.forEach((product, index) => {
    out.push(...productCard(product, {
      currency: product.currency || currency,
      buttonLabel: labelFor(product, index) || null,
      buttonId: cartActionId(product, index),
    }));
  });
}

module.exports = { productCard, cardCaption, pushProductCards, cartActionId, CARDS_MARK };
