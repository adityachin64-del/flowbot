// Build a compact domain hint for Sarvam Saaras from the bot and its active session.
// Whisper's prompt is deliberately bounded; the complete transcript still enters the
// normal FlowBot engine, which retains the customer's AI/session history.
const CONTEXT_FIELDS = [
  "context", "businessName", "businessDescription", "description", "name", "title",
  "label", "question", "prompt", "message", "greeting", "options", "products",
  "items", "faqs", "faq", "categories", "specifications", "keywords", "services",
];

function compact(value, depth = 0) {
  if (value == null || depth > 3) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((item) => compact(item, depth + 1)).filter(Boolean).join(", ");
  if (typeof value === "object") {
    return Object.entries(value).map(([key, item]) => {
      if (/token|secret|password|api.?key|authorization|credential/i.test(key)) return "";
      const text = compact(item, depth + 1);
      return text ? `${key}: ${text}` : "";
    }).filter(Boolean).join("; ");
  }
  return "";
}

function buildVoiceContext(flow, session) {
  const parts = [];
  if (flow?.name) parts.push(`Business/bot: ${flow.name}`);
  for (const node of Array.isArray(flow?.nodes) ? flow.nodes : []) {
    const config = node?.config || {};
    const fields = CONTEXT_FIELDS.filter((key) => config[key] !== undefined && config[key] !== null && config[key] !== "");
    if (!fields.length) continue;
    const values = fields.map((key) => `${key}: ${compact(config[key])}`).filter((item) => !item.endsWith(": "));
    if (values.length) parts.push(`${node.type || "block"}: ${values.join(" | ")}`);
  }
  const vars = session?.vars && typeof session.vars === "object" ? session.vars : {};
  const usefulVars = Object.entries(vars).filter(([key, value]) => value != null && value !== "" && !/token|secret|password|api.?key|authorization/i.test(key));
  if (usefulVars.length) parts.push(`Current conversation details: ${compact(Object.fromEntries(usefulVars))}`);
  const histories = [session?.aiHist, session?.aiTakeoverHistory, session?.aiShopHistory];
  for (const history of histories) {
    const entries = Array.isArray(history) ? history : Object.values(history || {}).flatMap((item) => Array.isArray(item) ? item : []);
    const recent = entries.slice(-8).map((entry) => `${entry.role || "chat"}: ${String(entry.content || "").slice(0, 180)}`).filter((entry) => !entry.endsWith(": "));
    if (recent.length) parts.push(`Recent conversation: ${recent.join(" | ")}`);
  }
  return parts.join(". ").replace(/\s+/g, " ").slice(0, 900);
}

const SPEAKABLE_TYPES = new Set(["store_catalog", "product_showcase", "product_card", "menu", "clickable_menu", "quick_reply", "interactive_list"]);
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{20E3}]/gu;

/**
 * The words a customer is likely to say out loud, for the recognizer to weigh.
 *
 * A speech prompt works as a word list, not as prose. buildVoiceContext is the
 * right shape for a language model reading a conversation, and the wrong one
 * here: prices, emoji, field labels and the shop's standing instructions are not
 * things anyone says into a voice note, and inside a bounded prompt they crowd
 * out the handful of terms that are. A recognizer that has been shown "Gym &
 * training" has a reason to prefer it over "Jin"; one shown a paragraph about
 * recommending by training frequency does not.
 */
function buildSpeechVocabulary(flow, limit = 900) {
  const terms = [];
  const seen = new Set();
  const push = (value) => {
    const text = String(value == null ? "" : value).replace(EMOJI, " ").replace(/\s+/g, " ").trim();
    const key = text.toLowerCase();
    if (!text || text.length > 48 || seen.has(key) || !/[a-z\u0900-\u097F]/i.test(text)) return;
    seen.add(key);
    terms.push(text);
  };
  push(flow?.name);
  for (const node of Array.isArray(flow?.nodes) ? flow.nodes : []) {
    const config = node?.config || {};
    if (!SPEAKABLE_TYPES.has(node?.type)) continue;
    push(config.title);
    push(config.category);
    for (const option of Array.isArray(config.options) ? config.options : []) {
      push(typeof option === "string" ? option : option?.label || option?.text || option?.value);
    }
    for (const key of ["products", "items"]) {
      for (const product of Array.isArray(config[key]) ? config[key] : []) {
        push(typeof product === "string" ? product : product?.name || product?.title);
      }
    }
  }
  let out = "";
  for (const term of terms) {
    const next = out ? out + ", " + term : term;
    if (next.length > limit) break;
    out = next;
  }
  return out;
}

module.exports = { buildVoiceContext, buildSpeechVocabulary };
