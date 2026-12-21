const test = require("node:test");
const assert = require("node:assert/strict");
const { buildVoiceContext, buildSpeechVocabulary } = require("../voice-context");

test("voice transcription context includes business catalog, instructions and session context", () => {
  const context = buildVoiceContext({
    name: "Kirana Store",
    nodes: [
      { type: "ai_reply", config: { context: "Answer in Hinglish", greeting: "Namaste" } },
      { type: "store_catalog", config: { products: [{ name: "Amul Gold Milk", price: 68, specifications: "500 ml" }] } },
      { type: "faq", config: { faqs: [{ question: "Delivery kab hai?", answer: "Same day" }] } },
    ],
  }, { vars: { customerName: "Ravi" }, aiHist: { node1: [{ role: "user", content: "Mujhe Amul Gold chahiye" }] } });
  assert.match(context, /Kirana Store/);
  assert.match(context, /Amul Gold Milk/);
  assert.match(context, /Answer in Hinglish/);
  assert.match(context, /Ravi/);
  assert.match(context, /Mujhe Amul Gold chahiye/);
});

test("voice transcription context excludes credentials and stays bounded", () => {
  const context = buildVoiceContext({ name: "Store", nodes: [{ type: "http_request", config: { context: "Store context", apiKey: "do-not-send" } }] }, { vars: { note: "x".repeat(2000), password: "secret" } });
  assert.ok(context.length <= 900);
  assert.doesNotMatch(context, /do-not-send|secret/);
});

test("the speech vocabulary is the words a customer says, not the shop's prose", () => {
  const flow = {
    name: "Crestline Sports",
    nodes: [
      { type: "welcome", config: { message: "🏃 Welcome to Crestline Sports!" } },
      { type: "ai_sales_employee", config: { context: "Ask what the customer trains for before recommending anything." } },
      { type: "store_catalog", config: { title: "Gym & training", currency: "₹", products: [
        { name: "Resistance Band Set", price: 999, specifications: "5 bands · 5-25kg" },
      ] } },
    ],
  };
  const vocabulary = buildSpeechVocabulary(flow);
  assert.equal(vocabulary, "Crestline Sports, Gym & training, Resistance Band Set");
  // The things nobody speaks into a voice note stay out of a bounded prompt.
  assert.ok(!vocabulary.includes("999"), "prices are not spoken");
  assert.ok(!vocabulary.includes("🏃"), "emoji are not spoken");
  assert.ok(!/recommending/.test(vocabulary), "the standing instructions are not spoken");
});

test("the speech vocabulary drops repeats and stays inside its budget", () => {
  const flow = { name: "Shop", nodes: [
    { type: "store_catalog", config: { title: "Running", products: [{ name: "Running" }, { name: "Pacer" }] } },
    { type: "menu", config: { options: ["Pacer", "Talk to a person"] } },
  ] };
  assert.equal(buildSpeechVocabulary(flow), "Shop, Running, Pacer, Talk to a person");
  const many = { name: "Shop", nodes: [{ type: "store_catalog", config: {
    products: Array.from({ length: 200 }, (_, i) => ({ name: "Product number " + i })) } }] };
  assert.ok(buildSpeechVocabulary(many).length <= 900);
});

test("a flow with nothing speakable yields no vocabulary", () => {
  assert.equal(buildSpeechVocabulary({ nodes: [{ type: "welcome", config: { message: "Hi" } }] }), "");
  assert.equal(buildSpeechVocabulary(null), "");
});
