const API = "/api/global-leads";
let stopped = false;
let token = "";
const headers = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${token}` });
const post = async (path, body = {}) => {
  let response;
  try { response = await fetch(API + path, { method: "POST", headers: headers(), body: JSON.stringify(body) }); }
  catch (error) { error.networkFailure = true; throw error; }
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) { const error = new Error(data.error || `Request failed (${response.status})`); error.apiFailure = true; throw error; }
  return data;
};
const clean = value => String(value || "").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim().slice(0, 6000);
const scoreBuyer = text => {
  const s = String(text || "").toLowerCase();
  let score = 0;
  if (/looking to buy|want to buy|willing to buy|planning to buy|need to buy|searching for.*(flat|house|home|property)/.test(s)) score += 30;
  if (/looking for.*(flat|apartment|2bhk|3bhk|house|home)|need.*(flat|apartment|2bhk|3bhk)/.test(s)) score += 25;
  if (/buyer requirement|property wanted|flat wanted|want to purchase|purchase a flat|buy a flat/.test(s)) score += 25;
  if (/\b(budget|\d+\s*(lakh|lac|cr|crore))\b/.test(s)) score += 12;
  if (/\b(lb nagar|hyderabad|2bhk|3bhk|gated community|ready to move)\b/.test(s)) score += 10;
  if (/for sale|owner selling|rent|rental|broker|agent|advertisement|property listing/.test(s)) score -= 20;
  return Math.max(0, Math.min(100, score));
};
const privateHost = host => host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host === "::1" || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2[0-9]|3[01])\./.test(host) || /^fc[0-9a-f]{2}:/i.test(host) || /^fe80:/i.test(host);
async function inspect(item, task, campaignId) {
  const title = String(item.title || "").trim();
  const link = String(item.link || "");
  let url;
  try { url = new URL(link); } catch { return null; }
  if (!title || !["http:", "https:"].includes(url.protocol) || url.username || url.password || privateHost(url.hostname.toLowerCase().replace(/^\[|\]$/g, ""))) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (/google\.[a-z.]+$|google\.[a-z.]+\/maps|youtube\.com$|youtu\.be$|facebook\.com$|linkedin\.com$|instagram\.com$|tiktok\.com$|x\.com$|twitter\.com$/.test(host)) return null;
  if (/how to|what is|guide|tips|template|research|study|report|webinar|course|podcast|press release|\b(blog|news|article)\b|\b(software|mobile app|billing app|pos system|crm|saas)\b/i.test(title)) return null;
  let pageEvidence = "";
  let html = "";
  try {
    const response = await fetch(link, { mode: "cors", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(7000) });
    if (response.ok && /text\/html/i.test(response.headers.get("content-type") || "")) {
      html = (await response.text()).slice(0, 500000);
      pageEvidence = clean(html);
    }
  } catch {
    // Retry a CORS-blocked public candidate through the authenticated backend fetch.
    try {
      const page = await post("/campaigns/" + encodeURIComponent(campaignId) + "/device/page", { url: link });
      html = String(page.html || '').slice(0, 500000);
      pageEvidence = clean(html);
    } catch {
      // Restricted, unavailable, oversized or non-HTML pages are skipped as evidence.
    }
  }
  const evidenceText = [title, item.snippet || "", pageEvidence].join(" ").toLowerCase();
  const buyer = !!task.buyerIntent;
  if (buyer) {
    const score = scoreBuyer(evidenceText);
    if (score < 25) return null;
    return {
      countryCode: task.countryCode, businessName: ("Buyer enquiry — " + title.replace(/\s*[|–-].*$/, "")).slice(0, 160),
      website: "", email: "", phone: "", sourceUrl: link, score,
      emailStatus: "not_collected",
      evidence: { entityType: "individual_buyer_intent", title, snippet: String(item.snippet || "").slice(0, 900), pageEvidence, query: task.query, audience: task.audience || "", buyerIntentScore: score, discoveredAt: new Date().toISOString(), contactPolicy: "Personal contact details are not collected." }
    };
  }
  const category = String(task.businessType || "").toLowerCase().replace(/s$/, "");
  const words = category.split(/\s+/).filter(x => x.length > 3);
  const categoryMatch = words.length ? words.some(word => evidenceText.includes(word)) : /restaurant|cafe|bakery|salon|barber|gym|clinic|dentist|hotel|shop|store|agency|plumb|electric|clean|repair|account|business/.test(evidenceText);
  const operational = /opening hours|business hours|contact us|call us|visit us|our location|find us|book now|make a reservation|menu|order online|our services|our products|directions|\btel:|\baddress\b|\bphone\b|\bappointments?\b|\breservations?\b|whatsapp|contact|location|hours/.test(evidenceText);
  const place = String(task.location || "").toLowerCase().trim();
  if (!categoryMatch || !operational || (place && !evidenceText.includes(place) && !/\bindonesia\b/.test(evidenceText))) return null;
  const snippetText = String(item.snippet || "");
  const pageEmails = (html.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map(x => x.toLowerCase()).filter(x => x.split("@")[1] === host || x.split("@")[1].endsWith("." + host));
  const snippetEmails = (snippetText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map(x => x.toLowerCase());
  const emails = [...new Set([...pageEmails, ...snippetEmails])].slice(0, 5);
  const pagePhones = [...html.matchAll(/href\s*=\s*["']tel:([^"']+)["']/gi)].map(m => decodeURIComponent(m[1]).replace(/[^+\d]/g, ""));
  const snippetPhones = (snippetText.match(/(?:\+?\d[\d().\s-]{6,}\d)/g) || []).map(x => x.trim().replace(/[.()\s-]/g, ""));
  const phones = [...new Set([...pagePhones, ...snippetPhones].filter(x => /^\+?\d{7,15}$/.test(x)))].slice(0, 5);
  return {
    countryCode: task.countryCode, businessName: title.replace(/\s*[|–-].*$/, "").slice(0, 160),
    website: url.origin, email: emails[0] || "", phone: phones[0] || "", sourceUrl: link,
    score: emails.length ? 70 : phones.length ? 60 : 35, emailStatus: emails.length ? (pageEmails.length ? "public_on_website" : "public_on_search") : "not_found",
    evidence: { entityType: "business", validationStatus: "passed", title, snippet: String(item.snippet || "").slice(0, 900), pageEvidence, query: task.query, audience: task.audience || "", discoveredAt: new Date().toISOString(), emailEvidence: pageEmails.length ? "official website HTML read by browser" : emails.length ? "search-result snippet" : "not found", phoneEvidence: pagePhones.length ? "website tel link read by browser" : phones.length ? "search-result snippet" : "not found", contactProvenance: { method: "browser-read public website and search-result snippets", emailSource: pageEmails.length ? link : emails.length ? "Search result snippet" : "", phoneSource: pagePhones.length ? link : phones.length ? "Search result snippet" : "" }, executionMode: "device" }
  };
}
async function run(campaignId) {
  stopped = false;
  while (!stopped) {
    const packet = await post(`/campaigns/${encodeURIComponent(campaignId)}/device/claim`);
    if (packet.status !== "running") {
      postMessage({ type: packet.status || "idle", detail: packet });
      return;
    }
    postMessage({ type: "progress", taskIndex: packet.taskIndex + 1, totalTasks: packet.totalTasks });
    const candidates = await Promise.all((packet.results || []).slice(0, 10).map(item => inspect(item, packet.task, campaignId)));
    const leads = candidates.filter(Boolean);
    const result = await post(`/campaigns/${encodeURIComponent(campaignId)}/device/complete`, { leads });
    postMessage({ type: "checkpoint", result });
    if (["completed", "partial", "paused", "cancelled"].includes(result.status)) {
      postMessage({ type: result.status, detail: result });
      return;
    }
  }
}
onmessage = async event => {
  const data = event.data || {};
  if (data.type === "stop") { stopped = true; return; }
  if (data.type !== "start" || !data.campaignId || !data.token) return;
  token = data.token;
  try { await run(data.campaignId); }
  catch (error) {
    if (error?.networkFailure || error?.apiFailure) { postMessage({ type: "network_error", error: String(error?.message || error) }); return; }
    try {
      const response = await post(`/campaigns/${encodeURIComponent(data.campaignId)}/device/fail`, { reason: String(error?.message || error).slice(0, 400) });
      postMessage({ type: "fallback", detail: response, error: String(error?.message || error) });
    } catch (fallbackError) {
      postMessage({ type: "error", error: String(fallbackError?.message || fallbackError) });
    }
  }
};
