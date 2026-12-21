const test = require("node:test");
const assert = require("node:assert/strict");
const { transcribeBuffer } = require("../meta");

/** Capture what Sarvam is actually sent, and answer however the test wants. */
function stubSarvam(t, responses) {
  const calls = [];
  const oldKey = process.env.SARVAM_API_KEY;
  const oldFetch = global.fetch;
  process.env.SARVAM_API_KEY = "test-key";
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), prompt: init.body.get("prompt"), model: init.body.get("model") });
    return responses[Math.min(calls.length - 1, responses.length - 1)];
  };
  t.after(() => {
    global.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.SARVAM_API_KEY; else process.env.SARVAM_API_KEY = oldKey;
  });
  return calls;
}

const ok = (transcript) => ({ ok: true, status: 200, json: async () => ({ transcript }) });
const bad = (status) => ({ ok: false, status, statusText: "Bad Request", json: async () => ({ error: { message: "unknown field" } }) });

test("the shop's vocabulary reaches Sarvam", async (t) => {
  const calls = stubSarvam(t, [ok("Show me gym products")]);
  const transcript = await transcribeBuffer(Buffer.from("audio"), "audio/ogg", "Crestline Sports, Gym & training");
  assert.equal(transcript, "Show me gym products");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].prompt, "Crestline Sports, Gym & training", "the hint was taken and never sent before");
});

test("a vocabulary Sarvam will not take does not cost the customer their voice note", async (t) => {
  const calls = stubSarvam(t, [bad(400), ok("Show me gym products")]);
  const transcript = await transcribeBuffer(Buffer.from("audio"), "audio/ogg", "Gym & training");
  assert.equal(transcript, "Show me gym products", "it retried without the hint rather than failing");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].prompt, null, "the retry carries no hint");
});

test("a real failure is still a failure, and is not retried forever", async (t) => {
  const calls = stubSarvam(t, [bad(401)]);
  await assert.rejects(() => transcribeBuffer(Buffer.from("audio"), "audio/ogg", "Gym & training"), /Sarvam transcription failed/);
  assert.equal(calls.length, 1, "a 401 is not an unsupported-field problem");
});

test("no vocabulary means no prompt field at all", async (t) => {
  const calls = stubSarvam(t, [ok("hello")]);
  await transcribeBuffer(Buffer.from("audio"), "audio/ogg", "   ");
  assert.equal(calls[0].prompt, null);
});
