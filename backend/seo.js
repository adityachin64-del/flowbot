// ============================================================
// SEO pages — server-rendered marketing/content pages.
// Static HTML (no JS framework) so crawlers, AI assistants and
// social scrapers get full content instantly. The app itself
// lives at /app; these pages link into it.
// Also generates sitemap.xml + llms.txt from the same registry.
// ============================================================

const CANONICAL = "https://flochatbot.com";
const WHATSAPP_MINI_STORE = require("./seo-mini-store");
const SHOPIFY_PAGE = require("./seo-shopify");
const GLOBAL_LEAD_SEO_PAGES = require("./seo-global-lead-pages");
const GLOBAL_LEAD_ARTICLES = require("./seo-global-lead-articles");
const SEO_CONTENT_REFRESH = require("./seo-content-refresh");
const LASTMOD = "2026-12-15"; // bump when page copy changes

/* ------------------------------ helpers ------------------------------ */

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// FAQ block: visible <details> list + matching FAQPage JSON-LD
const faqHtml = (faqs) =>
  faqs
    .map(
      (f) => `<details class="faq"><summary>${esc(f.q)}</summary><p>${f.a}</p></details>`
    )
    .join("\n");

const faqJsonLd = (faqs) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a.replace(/<[^>]+>/g, "") },
  })),
});

const breadcrumbJsonLd = (page) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "FlowBot", item: `${CANONICAL}/` },
    { "@type": "ListItem", position: 2, name: page.crumb || page.h1, item: `${CANONICAL}${page.path}` },
  ],
});

const orgJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "FlowBot",
  url: `${CANONICAL}/`,
  logo: `${CANONICAL}/icon-512.png`,
};

const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "FlowBot",
  url: `${CANONICAL}/`,
};

const appJsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "FlowBot",
  applicationCategory: "BusinessApplication",
  applicationSubCategory: "Chatbot Builder",
  operatingSystem: "Web",
  url: `${CANONICAL}/`,
  description:
    "Free visual drag-and-drop WhatsApp bot builder. Design chatbot flows on a canvas, test them in a live simulator, launch on Meta WhatsApp Cloud API, Twilio, Green API or Whapi.cloud, or export the complete bot code as a ZIP.",
  offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
  featureList: [
    "Drag & drop flowchart bot designer",
    "40+ ready-made WhatsApp feature blocks",
    "Block Lab — build your own custom blocks from steps",
    "AI Builder — describe your bot in chat, get the flowchart",
    "Ready templates: restaurant, bank, hotel, chess academy, online store, gym",
    "Live chat simulator",
    "Meta Cloud API, Twilio, Green API and Whapi.cloud integrations",
    "HTTP Request block to call any external API",
    "AI Reply block powered by Z.ai GLM-4.7-Flash, with optional BYOK providers",
    "Embeddable website chat widget (same flow, no WhatsApp needed)",
    "Public share pages — let anyone try your bot live and clone it",
    "Per-bot analytics: conversations, messages, channels",
    "Full bot code export as ZIP (Node.js + Express)",
  ],
};

const videoJsonLd = {
  "@context": "https://schema.org",
  "@type": "VideoObject",
  name: "FlowBot demo — build a WhatsApp bot as a flowchart",
  description:
    "Load a restaurant template, edit blocks on the canvas, book a table in the live simulator, and see the bot's exportable code — all inside FlowBot's free WhatsApp bot builder.",
  thumbnailUrl: `${CANONICAL}/demo-poster.jpg`,
  contentUrl: `${CANONICAL}/demo.mp4`,
  uploadDate: "2026-07-16",
  duration: "PT1M10S",
};

/* ------------------------------ layout ------------------------------ */

const CSS = `
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#17301f;background:#f4f8f5;line-height:1.65}
a{color:#0e7a4b}h1,h2,h3{line-height:1.25;color:#0b2818}
/* The shell was 1000px wide on every screen, so a 1830-pixel monitor spent
   830 of them on empty margin. It widens -- but a wider shell makes every
   paragraph wider too, and a 1200px line of prose is harder to read than a
   narrow one, so the measure is capped separately below. */
.wrap{max-width:1440px;margin:0 auto;padding:0 clamp(20px,3vw,48px)}
section p,section li,article.doc p,article.doc li,.doc p,.doc li{max-width:72ch}
/* An article in a 1280 shell would otherwise sit against the left edge with a
   third of the screen empty beside it. The column centres; the measure inside
   it is still capped above. */
article.doc{max-width:880px;margin-inline:auto}
header.site{background:rgba(255,255,255,.88);backdrop-filter:saturate(140%) blur(8px);border-bottom:1px solid #e2ede6;position:sticky;top:0;z-index:5}
header.site .wrap{display:flex;align-items:center;gap:14px;padding:11px clamp(20px,3vw,48px);flex-wrap:wrap}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:20px;color:#0b2818;text-decoration:none}
.logo svg{border-radius:9px}
nav.top{display:flex;gap:2px;flex-wrap:wrap;font-size:14.5px;margin-left:auto;align-items:center}
nav.top a{text-decoration:none;color:#3c5a48;font-weight:600;padding:7px 11px;border-radius:7px;line-height:1.3}
nav.top a:hover{color:#0b2818;background:#eef5f0}
nav.top a[aria-current="page"]{color:#0b2818;background:#e4efe8}
nav.top a:focus-visible{outline:2px solid #0f7a4f;outline-offset:1px}
nav.top .navsep{width:1px;height:20px;background:#dfe9e3;margin:0 8px}
nav.top a.navhelp{color:#5b7466}
nav.top a.cta{margin-left:10px;padding:10px 18px}
@media(max-width:860px){nav.top{gap:0;font-size:14px}nav.top .navsep{display:none}nav.top a{padding:6px 9px}nav.top a.cta{margin-left:4px}}
.cta,a.cta{background:#25D366;color:#06130b;font-weight:800;padding:10px 18px;border-radius:999px;text-decoration:none;display:inline-block}
.cta:hover{background:#1fc25b}
.cta.big{font-size:18px;padding:14px 28px}
/* The hero is the one block that should use the width: two real columns, and
   a wash that runs edge to edge behind them so the page does not read as a
   narrow card floating in white. */
/* A hero demo instead of a video thumbnail. A poster frame asks to be clicked
   before it shows anything; this shows the product working the moment the page
   paints -- a staff message arriving, the employee asking for the one detail it
   was not given, and the row landing in the register. CSS only, no script. */
.hdemo{background:#fff;border:1px solid #d9e5dd;border-radius:14px;box-shadow:0 1px 2px rgba(11,40,24,.05),0 18px 44px -28px rgba(11,40,24,.45);overflow:hidden;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.14fr)}
.hdemo .chat{background:#e9e3d9;background-image:radial-gradient(rgba(11,40,24,.07) .7px,transparent .7px);background-size:14px 14px;padding:12px 11px;display:flex;flex-direction:column;gap:8px;min-height:352px;justify-content:flex-start}
.hdemo .who{display:flex;align-items:center;gap:7px;font-size:11px;color:#3c5848;font-weight:700;margin-bottom:2px}
.hdemo .who i{width:7px;height:7px;border-radius:50%;background:#1fa463;font-style:normal}
.hdemo .m{max-width:93%;font-size:12.5px;line-height:1.5;padding:7px 10px;border-radius:9px;background:#fff;color:#17301f;box-shadow:0 1px 1px rgba(11,40,24,.1);opacity:0}
.hdemo .m.out{align-self:flex-end;background:#d7f3c9;border-top-right-radius:2px}
.hdemo .m.in{align-self:flex-start;border-top-left-radius:2px}
.hdemo .m b{font-weight:700}
.hdemo .sheet{padding:14px 14px 16px;border-left:1px solid #e4ece7;min-width:0}
.hdemo .sheet h4{margin:0 0 9px;font-size:11px;letter-spacing:.09em;text-transform:uppercase;color:#6d8478;font-weight:700}
.hdemo table{width:100%;border-collapse:collapse;font-size:12px}
.hdemo th{text-align:left;font-size:9.5px;letter-spacing:.06em;text-transform:uppercase;color:#8aa093;font-weight:700;padding:0 6px 5px 0;white-space:nowrap}
.hdemo td{padding:6.5px 6px 6.5px 0;border-top:1px solid #edf2ee;color:#2a4536;white-space:nowrap;font-variant-numeric:tabular-nums}
.hdemo tr.new{opacity:0}
.hdemo tr.new td{background:#e4f7e9}
.hdemo .foot{margin-top:10px;font-size:10.5px;color:#7b9185}
/* The first message never fades: a visitor landing at the wrong moment of the
   loop, or any crawler taking one frame, would otherwise meet an empty panel.
   The rest arrive in turn and stay until the cycle restarts. */
@keyframes hd1{0%,100%{opacity:1;transform:none}}
@keyframes hd2{0%,18%{opacity:0;transform:translateY(5px)}24%,100%{opacity:1;transform:none}}
@keyframes hd3{0%,40%{opacity:0;transform:translateY(5px)}46%,100%{opacity:1;transform:none}}
@keyframes hd4{0%,62%{opacity:0;transform:translateY(5px)}68%,100%{opacity:1;transform:none}}
@keyframes hdrow{0%,68%{opacity:0;transform:translateX(-6px)}75%,100%{opacity:1;transform:none}}
/* nth-of-type counts divs, and the first div in here is the chat header, so
   every message was taking the previous message's timing and the last one took
   none at all -- it sat at opacity 0 for the whole loop. nth-child counts what
   is actually there. */
.hdemo .m:nth-child(2){animation:hd1 13s infinite both}
.hdemo .m:nth-child(3){animation:hd2 13s infinite both}
.hdemo .m:nth-child(4){animation:hd3 13s infinite both}
.hdemo .m:nth-child(5){animation:hd4 13s infinite both}
.hdemo tr.new{animation:hdrow 13s infinite both}
@media(prefers-reduced-motion:reduce){.hdemo .m,.hdemo tr.new{animation:none;opacity:1;transform:none}}
@media(max-width:620px){.hdemo{grid-template-columns:1fr}.hdemo .sheet{border-left:0;border-top:1px solid #e4ece7}}
.videoband{background:#fff;border:1px solid #e0eae4;border-radius:16px;padding:22px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.35fr);gap:28px;align-items:center}
@media(max-width:860px){.videoband{grid-template-columns:1fr}}
.hero{position:relative;padding:64px 0 40px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);gap:clamp(32px,4vw,72px);align-items:center}
.hero::before{content:"";position:absolute;inset:-18px calc(50% - 50vw) -24px;background:linear-gradient(170deg,#e9f5ed 0%,#f4f8f5 62%);z-index:-1}
.hero>div{min-width:0}
.hero h1{font-size:clamp(32px,4.6vw,60px);line-height:1.05;letter-spacing:-.022em;margin:0 0 16px}
.hero p.lead{font-size:19px;color:#33523f;margin:0 0 24px;max-width:54ch}
@media(max-width:900px){.hero{grid-template-columns:1fr;padding:38px 0 26px}}
.hero .sub{font-size:14px;color:#5b7466;margin-top:12px}
.hero .ownline{font-size:20px;font-weight:800;color:#0e7a4b;margin:0 0 16px}
.hero .ownline strong{color:#0b2818;border-bottom:3px solid #25D366}
.ownbanner{background:linear-gradient(135deg,#0b2818,#0e7a4b);border-radius:18px;padding:26px 30px;color:#eafff2}
.ownbanner .ownbig{font-size:clamp(20px,3vw,26px);font-weight:800;color:#fff;margin-bottom:8px}
.ownbanner p{margin:0;color:#c9ead6;font-size:16px}
.ownbanner a{color:#8fe0ae;font-weight:700}
.videowrap{margin-top:18px}
.hero .videowrap{margin-top:0}
.hero .videowrap .sub{margin-top:10px}
.promoband{display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:linear-gradient(135deg,#0b2818,#0e7a4b);border-radius:14px;padding:16px 20px;color:#eafff2;margin:6px 0 18px;font-size:15px}
.promoband a.cta{flex-shrink:0}
.exitwrap{position:fixed;inset:0;background:rgba(11,40,24,.55);display:flex;align-items:center;justify-content:center;z-index:60;padding:20px}
.exitwrap[hidden]{display:none}
.exitcard{background:#fff;border-radius:18px;max-width:430px;width:100%;padding:28px;text-align:center;box-shadow:0 24px 60px rgba(11,40,24,.35)}
.exitcard .exitemoji{font-size:36px;margin-bottom:6px}
.exitcard h3{margin:0 0 8px;font-size:22px}
.exitcard p{margin:0 0 18px;color:#44604f;font-size:15px}
.exitclose{display:block;margin:12px auto 0;border:none;background:none;color:#5b7466;font-size:13px;cursor:pointer;text-decoration:underline;font-family:inherit}
.videowrap video{width:100%;height:auto;display:block;border-radius:16px;border:1px solid #dbe7de;box-shadow:0 14px 40px rgba(11,40,24,.16);background:#0b2818}
.hero svg{max-width:100%;height:auto}
section{padding:26px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px;margin-top:18px}
.card{background:#fff;border:1px solid #e2ede6;border-radius:14px;padding:18px}
.card h3{margin:0 0 8px;font-size:17px}
.card p{margin:0;font-size:15px;color:#44604f}
table{border-collapse:collapse;width:100%;margin-top:14px;background:#fff;border-radius:12px;overflow:hidden;font-size:15px}
th,td{border:1px solid #e2ede6;padding:10px 14px;text-align:left;vertical-align:top}
th{background:#eaf6ee}
.tablewrap{overflow-x:auto}
figure.shot{margin:22px 0}
figure.shot img{display:block;width:100%;height:auto;border:1px solid #d7e3da;border-radius:8px;box-shadow:0 1px 2px rgba(22,47,33,.06),0 10px 24px -16px rgba(22,47,33,.25)}
figure.shot figcaption{margin-top:9px;font-size:14px;color:#5b7466}
.faq{background:#fff;border:1px solid #e2ede6;border-radius:12px;padding:14px 18px;margin:10px 0}
.faq summary{font-weight:700;cursor:pointer}
.faq p{margin:10px 0 4px;color:#44604f}
article.doc p, article.doc li{color:#2c4636;font-size:16.5px}
article.doc h2{margin-top:38px;font-size:26px}
ol.steps li{margin-bottom:14px}
/* Twenty-eight links all set in bright green read as twenty-eight things
   shouting at once. Headings carry the structure, links sit back until you
   point at one, and the brand column is wider than the lists beside it. */
footer.site{background:#0b2818;color:#9ab8a6;margin-top:56px;padding:56px 0 0;font-size:14.5px}
footer.site a{color:#9fbcab;text-decoration:none}
footer.site a:hover{color:#fff}
footer.site .cols{display:grid;grid-template-columns:1.5fr repeat(4,minmax(0,1fr));gap:40px 32px}
@media(max-width:980px){footer.site .cols{grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:30px 24px}}
footer.site .brand p{margin:10px 0 0;max-width:34ch;color:#89a894;line-height:1.6}
footer.site .brandname{color:#fff;font-weight:800;font-size:17px;letter-spacing:-.01em}
footer.site h4{color:#dcebe2;margin:0 0 12px;font-size:11px;letter-spacing:.11em;text-transform:uppercase;font-weight:700}
footer.site ul{list-style:none;margin:0;padding:0}
footer.site li{margin:8px 0;line-height:1.45}
footer.site .fbottom{margin-top:44px;border-top:1px solid #1b3d2a;padding:18px 0 24px;display:flex;align-items:center;gap:18px;flex-wrap:wrap;font-size:13px;color:#7b9a87}
footer.site .fbadges{margin-left:auto;display:flex;align-items:center;gap:14px;flex-wrap:wrap;opacity:.72}
footer.site .fbadges img{height:30px;width:auto;display:block}
footer.site .fbadges a:hover{opacity:1}
.crumbs{font-size:13.5px;color:#5b7466;padding-top:18px}
.crumbs a{color:#5b7466}
.ctaband{background:#0b2818;border-radius:18px;padding:34px 28px;text-align:center;margin:44px 0 10px}
.ctaband h2{color:#fff;margin:0 0 8px}
.ctaband p{color:#bcd9c6;margin:0 0 20px}
`;

const LOGO_SVG = `<svg width="34" height="34" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#25D366"/><stop offset="1" stop-color="#128C7E"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#lg)"/><path d="M36 8 L18 36 h10 L26 56 L46 26 h-11 z" fill="#06130b"/></svg>`;

// The bar carried seven links at identical weight with no sign of where you
// were, and Help -- a WhatsApp group, off-site -- sat in the middle of them as
// though it were another product page. Product links group on the left of the
// bar, support is separated, and the page you are on is marked.
const NAV_LINKS = [
  ["/whatsapp-bot-templates", "Templates"],
  ["/whatsapp-bot-for-restaurants", "Use cases"],
  ["/ai-employee", "AI Employee"],
  ["/how-to-make-a-whatsapp-bot", "Guide"],
  ["/docs", "Docs"],
  ["/global-lead-finder", "Lead Finder"],
];
const navFor = (path = "") => `
<nav class="top" aria-label="Main">
  ${NAV_LINKS.map(([href, label]) =>
    `<a href="${href}"${path === href ? ' aria-current="page"' : ""}>${label}</a>`).join("\n  ")}
  <span class="navsep" aria-hidden="true"></span>
  <a class="navhelp" href="https://chat.whatsapp.com/JBWlJr0uxTvJjZ7hcjqPo8?s=sw&p=a&iam=2" target="_blank" rel="noopener noreferrer">Help</a>
  <a class="cta" href="/app">Open the builder</a>
</nav>`;
const NAV = navFor();

const FOOTER = `
<footer class="site"><div class="wrap">
  <div class="cols">
    <div class="brand">
      <div class="brandname">FlowBot</div>
      <p>A free drag-and-drop WhatsApp bot builder. Draw the conversation as a flowchart, test it live, launch it on your own provider, and take the code with you.</p>
    </div>
    <div>
      <h4>Product</h4>
      <ul>
        <li><a href="/app">Open the builder</a></li>
        <li><a href="/chatbot-flow-builder">Flow builder</a></li>
        <li><a href="/ai-employee">AI Employee</a></li>
        <li><a href="/whatsapp-bot-templates">Templates</a></li>
        <li><a href="/whatsapp-mini-store">WhatsApp Mini Store</a></li>
        <li><a href="/global-lead-finder">Columbus Leads</a></li>
        <li><a href="/#pricing">Pricing</a></li>
      </ul>
    </div>
    <div>
      <h4>Use cases</h4>
      <ul>
        <li><a href="/whatsapp-bot-for-restaurants">Restaurants</a></li>
        <li><a href="/whatsapp-bot-for-hotels">Hotels</a></li>
        <li><a href="/whatsapp-bot-for-ecommerce">Online stores</a></li>
        <li><a href="/shopify-whatsapp-integration">Shopify</a></li>
        <li><a href="/whatsapp-bots-for-clients">Agencies &amp; freelancers</a></li>
        <li><a href="/whatsapp-bot-for-developers">Developers</a></li>
      </ul>
    </div>
    <div>
      <h4>Learn</h4>
      <ul>
        <li><a href="/docs">Documentation</a></li>
        <li><a href="/how-to-make-a-whatsapp-bot">How to make a bot</a></li>
        <li><a href="/meta-whatsapp-cloud-api-setup">Cloud API setup</a></li>
        <li><a href="/export-whatsapp-bot-code">Export your code</a></li>
        <li><a href="/docs/blocks">Block reference</a></li>
        <li><a href="/whatsapp-bot-comparisons">How it compares</a></li>
        <li><a href="/b2b-lead-generation-playbook">Lead generation playbook</a></li>
      </ul>
    </div>
    <div>
      <h4>Company</h4>
      <ul>
        <li><a href="/#faq">FAQ</a></li>
        <li><a href="https://chat.whatsapp.com/JBWlJr0uxTvJjZ7hcjqPo8?s=sw&p=a&iam=2" target="_blank" rel="noopener noreferrer">Support on WhatsApp</a></li>
        <li><a href="/privacy-policy">Privacy policy</a></li>
        <li><a href="/terms-of-service">Terms of service</a></li>
        <li><a href="/data-deletion">Data deletion</a></li>
      </ul>
    </div>
  </div>
  <div class="fbottom">
    <span>&copy; ${new Date().getFullYear()} FlowBot</span>
    <div class="fbadges">
      <a href="https://smollaunch.com" target="_blank" rel="noopener"><img src="https://smollaunch.com/badges/featured.svg" alt="Featured on Smol Launch" loading="lazy" width="250" height="60" /></a>
      <a href="https://produk.co/flowbot?ref=badge" target="_blank" rel="noopener"><img src="https://produk.co/badge/flowbot.svg" alt="FlowBot on Produk.co" loading="lazy" width="220" height="54" /></a>
      <a href="https://www.website.show" title="Featured on website.show" target="_blank" rel="noopener"><img src="https://www.website.show/badge/websiteshow-badge-dark-c1.svg" alt="Featured on website.show" loading="lazy" width="216" height="64" /></a>
    </div>
  </div>
</div></footer>`;

// Exit-intent CTA: shown once per session when the cursor leaves through the
// top of the viewport (headed for the back button / tab bar). Desktop only —
// deliberately NOT a history/back-button hijack, which Chrome neutralizes and
// Google classes as an abusive experience.
const EXIT_CTA = `
<div class="exitwrap" id="exitcta" hidden>
  <div class="exitcard">
    <div class="exitemoji">👋</div>
    <h3>Before you go back…</h3>
    <p>The bot you're comparing platforms for? Build it <strong>free</strong> right now — no signup, live simulator, and you keep the full code.</p>
    <a class="cta" href="/app">Open the free builder</a>
    <button class="exitclose" id="exitclose">No thanks, keep reading</button>
  </div>
</div>
<script>(function(){var w=document.getElementById("exitcta");if(!w||!matchMedia("(pointer:fine)").matches)return;
try{if(sessionStorage.getItem("fb_exit"))return}catch(e){}
document.addEventListener("mouseout",function(e){
  if(e.clientY>8||e.relatedTarget||!w.hidden)return;
  w.hidden=false;
  try{sessionStorage.setItem("fb_exit","1")}catch(e){}
});
w.addEventListener("click",function(e){if(e.target===w)w.hidden=true});
document.getElementById("exitclose").addEventListener("click",function(){w.hidden=true});
})();</script>`;

const CTA_BAND = `
<div class="ctaband">
  <h2>Build your WhatsApp bot in minutes — free</h2>
  <p>No signup needed to try it. Drag blocks, wire them up, test in the simulator.</p>
  <a class="cta big" href="/app">Open the free builder</a>
</div>`;

function renderPage(page) {
  const url = `${CANONICAL}${page.path}`;
  const faviconHref = page.path === "/global-lead-finder" ? "/columbus-leads-favicon.svg" : "/favicon.svg";
  const jsonLd = [];
  if (page.path === "/") jsonLd.push(appJsonLd, websiteJsonLd, orgJsonLd, videoJsonLd);
  else jsonLd.push(breadcrumbJsonLd(page), orgJsonLd);
  if (page.schema) jsonLd.push(...page.schema);
  if (page.faqs && page.faqs.length) jsonLd.push(faqJsonLd(page.faqs));

  const crumbs =
    page.path === "/"
      ? ""
      : `<div class="crumbs wrap"><a href="/">Home</a> › ${esc(page.crumb || page.h1)}</div>`;

  const redirectScript =
    page.path === "/"
      ? `<script>try{if(localStorage.getItem("flowbot_token")&&location.search.indexOf("stay")<0)location.replace("/app")}catch(e){}</script>`
      : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.title)}</title>
<meta name="description" content="${esc(page.desc)}">
<link rel="canonical" href="${url}">
<meta name="robots" content="index, follow">
<meta name="theme-color" content="#25D366">
<link rel="icon" type="image/svg+xml" href="${faviconHref}">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="FlowBot">
<meta property="og:title" content="${esc(page.title)}">
<meta property="og:description" content="${esc(page.desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${CANONICAL}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="en_IN">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(page.title)}">
<meta name="twitter:description" content="${esc(page.desc)}">
<meta name="twitter:image" content="${CANONICAL}/og-image.png">
${redirectScript}
${jsonLd.map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join("\n")}
<style>${CSS}</style>
</head>
<body>
<header class="site"><div class="wrap">
  <a class="logo" href="/">${LOGO_SVG} FlowBot</a>
  ${navFor(page.path)}
</div></header>
${crumbs}
<main class="wrap">
${page.path !== "/" && page.h1 && !page.body.includes("<h1") ? `<h1>${esc(page.h1)}</h1>` : ""}
${page.body}
${page.faqs && page.faqs.length ? `<section id="faq"><h2>Frequently asked questions</h2>${faqHtml(page.faqs)}</section>` : ""}
${page.ctaBand || CTA_BAND}
</main>
${page.exitIntent ? EXIT_CTA : ""}
${FOOTER}
${page.path === "/" ? '<div id="flowbot-sidekick-root"></div><script src="/sidekick-widget.js" defer></script>' : ""}
</body>
</html>`;
}

/* ------------------------------ page copy ------------------------------ */

const HOME = {
  path: "/",
  crumb: "Home",
  priority: "1.0",
  changefreq: "weekly",
  title: "Free WhatsApp Chatbot Builder & Automation | FlowBot",
  desc: "Build a free WhatsApp chatbot with a visual no-code flow builder. Test live, connect Meta, Twilio, Green API or Whapi, and export your Node.js bot code.",
  h1: "The free WhatsApp chatbot builder that keeps you in control",
  body: `
<div class="hero">
  <div>
    <h1>Build a WhatsApp chatbot visually. Free, no code.</h1>
    <p class="ownline">Any provider's API. A bot that's <strong>100% yours</strong>.</p>
    <p class="lead">Drag blocks onto a canvas in the <a href="/chatbot-flow-builder">chatbot flow builder</a>, wire them together, test the conversation in a live simulator, and go live on Meta's WhatsApp Cloud API, Twilio, Green API or Whapi.cloud. When you're done, export the complete bot as runnable Node.js code that stays yours.</p>
    <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center"><a class="cta big" href="/app">Open the free builder</a><a class="cta big" href="/global-lead-finder" style="background:#0b7a4b;color:#fff">Find B2B leads</a></div>
    <p class="sub">No signup needed to try it · Nothing to install · Works in your browser</p>
  </div>
  <div>
    <div class="hdemo" role="img" aria-label="A staff member messages a pharmacy bot that 60 strips of Azithromycin arrived on batch B-1244; the employee asks for the expiry date, is told 9 August 2027, and writes the row into the Stock register.">
      <div class="chat">
        <div class="who"><i></i> Nirmal Medical · stock desk</div>
        <div class="m out">60 strips of Azithromycin 500mg came in from Kayaa, batch B-1244</div>
        <div class="m in">Got it. What is the expiry date on that batch?</div>
        <div class="m out">9 August 2027</div>
        <div class="m in"><b>Written in.</b> B-1244 · 60 · 2027-08-09</div>
      </div>
      <div class="sheet">
        <h4>Stock register · Google Sheet</h4>
        <table>
          <tr><th>Drug</th><th>Batch</th><th>Qty</th><th>Expiry</th></tr>
          <tr><td>Amoxicillin 500mg</td><td>B-1142</td><td>250</td><td>2027-03-14</td></tr>
          <tr><td>Paracetamol 650mg</td><td>B-1098</td><td>40</td><td>2027-01-05</td></tr>
          <tr><td>Cetirizine 10mg</td><td>B-0977</td><td>200</td><td>2026-12-01</td></tr>
          <tr><td>Metformin 500mg</td><td>B-1177</td><td>480</td><td>2028-09-30</td></tr>
          <tr><td>Pantoprazole 40mg</td><td>B-1210</td><td>120</td><td>2027-11-30</td></tr>
          <tr><td>Cefixime 200mg</td><td>B-1199</td><td>6</td><td>2027-01-19</td></tr>
          <tr class="new"><td>Azithromycin 500mg</td><td>B-1244</td><td>60</td><td>2027-08-09</td></tr>
        </table>
        <p class="foot">The employee wrote that row. Nobody opened the sheet.</p>
      </div>
    </div>
  </div>
</div>

<section>
  <div class="ownbanner">
    <div>
      <div class="ownbig">🔑 The API can be anyone's. The bot is 100% yours.</div>
      <p>Plug in Meta, Twilio, Green API or Whapi.cloud. Your choice, your account. FlowBot never sits between you and your customers. Starter and Scale plans include generated bot code export, so you can keep a copy of your bot.</p>
    </div>
  </div>
</section>

<section>
  <div class="videoband">
    <div>
      <h2 style="margin:0 0 10px">See the builder itself</h2>
      <p style="margin:0">Seventy seconds, recorded in the real thing: load a restaurant template, follow the flowchart, and book a table in the live simulator. No edit, no voiceover.</p>
    </div>
    <div class="videowrap">
      <video controls muted playsinline preload="none" poster="/demo-poster.jpg" width="1920" height="1080"
        aria-label="70-second FlowBot demo: load a restaurant template, tour the flowchart, book a table in the live simulator">
        <source src="/demo.mp4" type="video/mp4" />
        Your browser doesn't support embedded video. <a href="/demo.mp4">Download the demo</a> instead.
      </video>
    </div>
  </div>
</section>

<section id="pricing">
  <h2>Simple plans for every stage</h2>
  <p>Start free and upgrade when your business needs more AI usage, larger catalogs or premium integrations. <strong>Every plan includes unlimited bot creation.</strong></p>
  <div class="grid">
    <div class="card">
      <h3>Free</h3>
      <p style="font-size:30px;font-weight:850;margin:8px 0">$0 <span style="font-size:14px;font-weight:500">/ forever</span></p>
      <p>For trying FlowBot and building your first automations.</p>
      <ul>
        <li>Unlimited bots</li>
        <li>20 AI chats per day</li>
        <li>3 products per Store Catalog block</li>
        <li>Mini Store builder</li>
        <li>Data Tab: latest 4 records</li>
        <li>Community support</li>
      </ul>
      <a class="cta" href="/app">Start for free</a>
    </div>
    <div class="card" style="border:2px solid #059669">
      <h3>⭐ Starter</h3>
      <p style="font-size:30px;font-weight:850;margin:8px 0">$5.40 <span style="font-size:14px;font-weight:500">/ month · ₹499</span></p>
      <p>$54/year · ₹4,990 · For growing businesses.</p>
      <ul>
        <li>Everything in Free</li>
        <li>Unlimited bots</li>
        <li>1,000 AI chats per day</li>
        <li>20 products per Store Catalog block</li>
        <li>AI Takeover &amp; AI Shopping Assistant</li>
        <li>Shopify integration</li>
        <li>Full Data Tab and generated bot code export</li>
        <li>No FlowBot branding and basic analytics</li>
      </ul>
      <a class="cta" href="/billing">Choose Starter</a>
    </div>
    <div class="card">
      <h3>Scale</h3>
      <p style="font-size:30px;font-weight:850;margin:8px 0">$21.60 <span style="font-size:14px;font-weight:500">/ month · ₹1,999</span></p>
      <p>$216/year · ₹19,990 · For teams and higher-volume stores.</p>
      <ul>
        <li>Everything in Starter</li>
        <li>Unlimited bots</li>
        <li>5,000 AI chats per day</li>
        <li>100 products per Store Catalog block</li>
        <li>Advanced analytics</li>
        <li>Priority support</li>
      </ul>
      <a class="cta" href="/billing">Choose Scale</a>
    </div>
  </div>
  <p class="sub">Need more details? <a href="/billing">Compare plans and choose your billing period</a>. WhatsApp provider fees are separate.</p>
</section>

<section>
  <h2>Everything a WhatsApp business bot needs, as drag-and-drop blocks</h2>
  <p>FlowBot ships with <strong>40+ ready-made blocks</strong>: welcome messages, numbered menus, FAQ auto-replies, appointment booking, product catalogs and search, order status, payment links, CSAT ratings, language routing, business-hours logic, human handoff and more. Every block is configured with plain form fields. No code, no expressions to learn.</p>
  <div class="grid">
    <div class="card"><h3>🧩 Block Lab</h3><p>Invent your own blocks from simple steps: say, ask, set a variable, call an API, branch on a choice, or add an AI chat step. Your custom blocks appear in the palette like built-ins.</p></div>
    <div class="card"><h3>🤖 AI Builder</h3><p>Describe your bot in chat ("a bakery bot that takes cake orders") and FlowBot drafts the whole flowchart for you. You stay in control and edit every block.</p></div>
    <div class="card"><h3>💬 Live simulator</h3><p>Chat with your bot inside the builder before you launch. Every menu, branch and variable works exactly like it will on WhatsApp.</p></div>
    <div class="card"><h3>🔌 Four providers</h3><p>Activate on Meta WhatsApp Cloud API, Twilio, Green API or Whapi.cloud. Webhooks are set up for you.</p></div>
    <div class="card"><h3>📦 Code export</h3><p>Starter and Scale users can download their generated bot as a ZIP of clean Node.js + Express code and run it on their own server.</p></div>
    <div class="card"><h3>🎯 Deterministic by default</h3><p>Flows run exactly as drawn. No AI guessing in the middle of your checkout. Add AI only where you want it, using your own Anthropic, OpenAI or Gemini key.</p></div>
    <div class="card"><h3>🌐 Website chat widget</h3><p>Paste one script tag and the same bot runs as a chat bubble on your own website. No WhatsApp account needed to get value on day one.</p></div>
    <div class="card"><h3>📊 Built-in analytics</h3><p>Starter includes basic analytics; Scale adds advanced analytics for deeper reporting.</p></div>
  </div>
</section>

<section>
  <h2>Turn WhatsApp conversations into a simple online store</h2>
  <p>FlowBot also works as a WhatsApp Mini Store builder. Add a product catalog to your conversation, let customers browse items and build a cart, then connect order details, payment links and post-purchase support in the same flow. It is useful for small shops that want customers to discover and order products inside a familiar WhatsApp chat.</p>
  <p>Build a product enquiry or ordering journey with <a href="/app">the visual chatbot builder</a>, then test the catalog and checkout conversation in the simulator before you connect your provider.</p>
</section>

<section>
  <h2>Connect Shopify to your WhatsApp workflows</h2>
  <p>Already selling on Shopify? Connect your store to FlowBot and use dedicated workflow nodes to search products, look up orders, read inventory, create products or draft orders, and react to order and product events. Use the returned data in your existing WhatsApp conversation flows. See the <a href="/shopify-whatsapp-integration">Shopify WhatsApp integration guide</a> for supported operations and setup.</p>
</section>

<section>
  <h2>Start from a real template, not a blank canvas</h2>
  <p>FlowBot includes complete, working bots you can load with one click and make your own: a <a href="/whatsapp-bot-for-restaurants">restaurant ordering bot</a>, a <a href="/whatsapp-bot-for-hotels">77-block hotel concierge</a>, an <a href="/whatsapp-bot-for-ecommerce">online store bot</a> with catalog and order tracking, a bank assistant, a chess academy bot with class bookings, and a gym bot with free-trial booking. <a href="/whatsapp-bot-templates">Browse all templates →</a></p>
</section>

<section>
  <h2>Building for someone else?</h2>
  <p><a href="/whatsapp-bots-for-clients">Freelancers and agencies</a> use FlowBot to build client bots with zero platform cost: demo with a live share link, launch on the client's own number, and hand over the exported code as the deliverable. <a href="/whatsapp-bot-for-developers">Developers</a> treat it as a code generator: design the flow visually, export a standalone Node.js project, and keep building on top.</p>
</section>

<section>
  <h2>How FlowBot compares</h2>
  <div class="tablewrap">
  <table>
    <tr><th></th><th>FlowBot</th><th>Typical chatbot SaaS</th></tr>
    <tr><td>Price</td><td>Free</td><td>~$15–$99/month for WhatsApp</td></tr>
    <tr><td>Try without signup</td><td>Yes, in guest mode</td><td>Usually requires an account</td></tr>
    <tr><td>Own your bot's code</td><td>Yes, full Node.js source as a ZIP</td><td>No, flows live in their cloud</td></tr>
    <tr><td>Bring your own provider</td><td>Meta, Twilio, Green API, Whapi.cloud</td><td>Often a single built-in channel</td></tr>
    <tr><td>AI usage</td><td>Optional, with your own API key</td><td>Bundled, metered, marked up</td></tr>
  </table>
  </div>
  <p>Comparing specific tools? See how FlowBot stacks up against <a href="/wati-alternative">Wati</a>, <a href="/aisensy-alternative">AiSensy</a>, <a href="/manychat-alternative">ManyChat</a> and more in the <a href="/whatsapp-bot-comparisons">comparison hub</a>.</p>
</section>

<section>
  <h2>From idea to live WhatsApp bot in three steps</h2>
  <ol class="steps">
    <li><strong>Design.</strong> Drag blocks onto the canvas or load a template. Wire outputs to inputs to shape the conversation.</li>
    <li><strong>Test.</strong> Open the built-in simulator and chat with your bot. Fix wording, branches and variables instantly.</li>
    <li><strong>Launch.</strong> Connect <a href="/meta-whatsapp-cloud-api-setup">Meta WhatsApp Cloud API</a>, Twilio, Green API or Whapi.cloud, or <a href="/export-whatsapp-bot-code">export the code</a> and host it yourself.</li>
  </ol>
  <p>New to WhatsApp bots? Read the full guide: <a href="/how-to-make-a-whatsapp-bot">How to make a WhatsApp bot (free, step by step)</a>.</p>
</section>
 
<section>
  <h2>WhatsApp chatbot automation for everyday business tasks</h2>
  <p>A WhatsApp chatbot can do more than send an automatic greeting. A well-planned business chatbot can answer frequently asked questions, collect enquiry details, guide customers through product options, qualify leads and pass conversations to a person when a request needs individual attention. FlowBot lets you map these steps visually, so you can decide what the bot asks, which answer leads to each branch and when a human should take over.</p>
  <p>For example, a service business can collect a customer's name, preferred service and appointment details before routing the enquiry. A retailer can show a product catalog, collect an order and share the next step. A support team can use menus and FAQ replies to handle routine questions while keeping a clear route to human support.</p>
</section>

<section>
  <h2>WhatsApp chatbot ideas for small businesses</h2>
  <div class="grid">
    <div class="card"><h3>Restaurants and cafes</h3><p>Help customers browse menu options, ask common questions, collect takeaway or booking details and route special requests. Explore the <a href="/whatsapp-bot-for-restaurants">restaurant WhatsApp bot example</a>.</p></div>
    <div class="card"><h3>Online stores and retailers</h3><p>Let shoppers browse products, ask questions, add items to a cart and follow an order journey through WhatsApp. See the <a href="/whatsapp-bot-for-ecommerce">e-commerce WhatsApp bot</a>.</p></div>
    <div class="card"><h3>Hotels and hospitality</h3><p>Answer guest questions, share useful information and guide guests through common service requests with a structured conversation. View the <a href="/whatsapp-bot-for-hotels">hotel concierge bot</a>.</p></div>
    <div class="card"><h3>Consultants and service providers</h3><p>Collect project requirements, qualify enquiries, capture contact details and send complex questions to the right person.</p></div>
  </div>
  <p>These are starting points, not fixed scripts. You can adapt a <a href="/whatsapp-bot-templates">ready-made WhatsApp bot template</a> or create a new flow for your own products, services and customer journey.</p>
</section>

<section>
  <h2>Why use a visual no-code WhatsApp chatbot builder?</h2>
  <p>Traditional chatbot development often means writing and maintaining conversation logic in code. A visual WhatsApp chatbot builder makes that logic easier to inspect: each message, question, condition and action is represented by a block on a canvas. You can follow the path a customer takes, change a branch without rewriting the whole conversation and test the result before connecting a live WhatsApp number.</p>
  <p>FlowBot combines a drag-and-drop <a href="/chatbot-flow-builder">chatbot flow builder</a> with a live simulator and optional AI assistance. The core flow remains under your control. You can connect a supported WhatsApp provider, use the same flow as a website chat widget, or export a Node.js project when you want to customize and host the bot yourself.</p>
</section>

<section>
  <h2>Build a WhatsApp automation workflow that fits your process</h2>
  <p>Start by listing the questions customers ask most often and the information your team needs before responding. Turn each step into a message, menu, question, condition or action. Keep simple requests short, make important choices clear and provide a human handoff for exceptions. Then test common paths, including unexpected answers, before publishing the workflow.</p>
  <ol class="steps">
    <li><strong>Map the customer journey.</strong> Decide what customers need and what information your team must collect.</li>
    <li><strong>Create the conversation.</strong> Add messages, menus, questions, conditions and integrations on the visual canvas.</li>
    <li><strong>Test realistic scenarios.</strong> Use the simulator to check the main path, alternate choices and handoff points.</li>
    <li><strong>Connect and improve.</strong> Activate through your chosen provider, review conversations and refine the flow as your process changes.</li>
  </ol>
  <p>For a practical walkthrough, read <a href="/how-to-make-a-whatsapp-bot">how to make a WhatsApp bot step by step</a> or browse the <a href="/docs">FlowBot documentation</a>.</p>
</section>

<section>
  <h2>What people actually build with it</h2>
  <p>Each of these is a template you can open, run in the simulator and change, not a list of things that could in principle be done.</p>
  <div class="grid">
    <div class="card"><h3><a href="/whatsapp-bot-for-restaurants">Restaurants</a></h3><p>Menu, takeaway orders with item and quantity, table requests, and allergy questions routed to a person on purpose, because a bot should not answer those.</p></div>
    <div class="card"><h3><a href="/whatsapp-bot-for-hotels">Hotels</a></h3><p>Room enquiries, availability and check-in details, starting from a 77-block concierge template rather than a blank canvas.</p></div>
    <div class="card"><h3><a href="/whatsapp-bot-for-ecommerce">Online stores</a></h3><p>Catalogue browsing, cart, order status and payment links, wired to the product data you already keep.</p></div>
    <div class="card"><h3><a href="/ai-employee">AI Employee</a></h3><p>Answers from your own instructions and PDF, writes the row into your Google Sheet, and asks when a detail is missing instead of inventing it.</p></div>
    <div class="card"><h3><a href="/whatsapp-bots-for-clients">Agencies and freelancers</a></h3><p>A bot per client, handed over as exported code. The builder does not have to be part of the deal.</p></div>
    <div class="card"><h3><a href="/whatsapp-bot-for-developers">Developers</a></h3><p>HTTP Request blocks against your own API, custom blocks in the Block Lab, and the whole bot as a Node.js project you host.</p></div>
  </div>
  <p>Also worth a look: <a href="/whatsapp-bot-templates">the template gallery</a>, <a href="/chatbot-flow-builder">how the canvas works</a>, <a href="/whatsapp-mini-store">the WhatsApp mini store</a>, <a href="/shopify-whatsapp-integration">the Shopify connection</a>, <a href="/export-whatsapp-bot-code">what the code export contains</a>, <a href="/whatsapp-bot-comparisons">how it compares to Wati, AiSensy and the rest</a>, and <a href="/docs">the documentation</a>.</p>
</section>`,
  faqs: [
    {
      q: "Is FlowBot really free?",
      a: "Yes. The builder, all 40+ blocks, templates, the live simulator, provider activation and full code export are free. The only costs that can apply are whatever your WhatsApp provider charges for messages. Meta's Cloud API, for example, gives every number 1,000 free service messages a month, then bills per delivered message.",
    },
    {
      q: "Do I need to know how to code?",
      a: "No. You build the bot by dragging blocks and filling in plain form fields. Coding only becomes relevant if you choose to export your bot's Node.js source code and customize it further.",
    },
    {
      q: "Which WhatsApp providers does FlowBot support?",
      a: "Four: the official Meta WhatsApp Cloud API, Twilio's WhatsApp API, Green API, and Whapi.cloud. You connect your own account, and FlowBot configures the webhook and runs your flow.",
    },
    {
      q: "Does FlowBot use AI to run my bot?",
      a: "Not unless you add it. Flows are deterministic: they run exactly as drawn, which matters for things like orders and bookings. You can optionally add an AI Reply block or an AI step in custom blocks, powered by your own Anthropic, OpenAI or Google Gemini API key.",
    },
    {
      q: "Can I export my chatbot and host it myself?",
      a: "Yes, and it is FlowBot's signature feature. One click downloads a ZIP containing your complete bot as a standalone Node.js + Express project that you can run on any server. There is no lock-in.",
    },
    {
      q: "Can I try it without creating an account?",
      a: "Yes. Guest mode lets you build and simulate bots without signing up. You only need an account when you want to save bots to the cloud or activate a live WhatsApp connection.",
    },
    {
      q: "Does FlowBot integrate with Shopify?",
      a: "Yes. Connect a Shopify store and use workflow nodes to list/search products, get product and order details, read inventory, create/update products, add order tags, update order notes and create draft orders. Shopify order and product events can also trigger workflows. Shopify Storefront checkout and automatic outbound WhatsApp replies from webhooks are not currently supported.",
    },
    {
      q: "Can I put the same bot on my website?",
      a: "Yes. Every bot can be embedded as a website chat widget with a single script tag. The bubble runs the exact same flow as your WhatsApp bot, so you can serve web visitors before you even connect a WhatsApp provider. You can also publish a share page where anyone can try your bot live and clone it.",
    },
  ],
};

const GUIDE = {
  path: "/how-to-make-a-whatsapp-bot",
  crumb: "How to make a WhatsApp bot",
  priority: "0.9",
  changefreq: "monthly",
  title: "How to Make a WhatsApp Bot for Free (No Coding) — 2026 Guide",
  desc: "Step-by-step guide to creating a free WhatsApp chatbot without coding: design the flow visually, test it in a simulator, connect Meta Cloud API, Twilio, Green API or Whapi, and go live.",
  h1: "How to make a WhatsApp bot — free, without coding",
  body: `
<article class="doc">
<h1>How to make a WhatsApp bot — free, without coding</h1>
<p class="lead">A WhatsApp bot answers your customers automatically — menus, FAQs, orders, bookings — 24/7 inside the app they already use. This guide shows the whole process with <a href="/">FlowBot</a>, a free drag-and-drop builder, from blank canvas to a live bot on a real number.</p>

<h2>What you need before you start</h2>
<ul>
  <li><strong>A browser.</strong> FlowBot runs entirely on the web; there is nothing to install and you can start in guest mode without an account.</li>
  <li><strong>A WhatsApp provider account (only for going live).</strong> The official route is <a href="/meta-whatsapp-cloud-api-setup">Meta's WhatsApp Cloud API</a>, free to set up, with 1,000 free service messages a month per number. Twilio, Green API and Whapi.cloud also work and can be simpler for testing.</li>
</ul>

<h2>Step 1 — Design the conversation as a flowchart</h2>
<p>Open the <a href="/app">FlowBot builder</a> and drag blocks from the palette onto the canvas: start with a <em>Welcome Message</em>, add a <em>Menu Options</em> block ("1 — Order, 2 — Track, 3 — Talk to a human"), then wire each menu option to the blocks that handle it. There are 40+ blocks covering FAQs, bookings, catalogs, payment links, CSAT ratings, business hours and human handoff. If you'd rather not start from scratch, load one of the <a href="/whatsapp-bot-templates">free templates</a> or describe your bot to the AI Builder and edit the flowchart it drafts.</p>

<h2>Step 2 — Collect answers with variables</h2>
<p>Blocks like <em>Collect Info</em>, <em>Collect Phone</em> and <em>Ask &amp; save answer</em> store what the user types into named variables (like <code>{name}</code> or <code>{order_id}</code>) that later blocks can reuse — for example, "Thanks {name}, your order {order_id} ships today." FlowBot automatically asks for any variable a block needs but doesn't have yet.</p>

<h2>Step 3 — Test in the live simulator</h2>
<p>Click the simulator and chat with your bot exactly as a customer would. Menus, branches, variables and API calls behave identically to production, so you can fix wording and logic before anyone real talks to the bot.</p>

<h2>Need help while building? Ask Sidekick</h2>
<p>If you're unsure which block to use, how to configure a WhatsApp provider, or why a flow isn't behaving as expected, open <strong>Sidekick</strong> from the corner of FlowBot and ask in plain language. Sidekick is FlowBot's in-app guide that helps you understand features, follow setup steps and troubleshoot common issues while you build.</p>

<h2>Step 4 — Connect a WhatsApp provider</h2>
<p>To put the bot on a real number, open the bot's activation panel and pick a provider:</p>
<ol class="steps">
  <li><strong>Meta WhatsApp Cloud API (official, recommended).</strong> Create a free app at developers.facebook.com, add the WhatsApp product, and copy your access token and phone number ID into FlowBot. FlowBot gives you the webhook URL and verify token to paste back into Meta's dashboard.</li>
  <li><strong>Twilio.</strong> Use your Account SID and Auth Token; the Twilio Sandbox is a fast way to demo a bot in minutes.</li>
  <li><strong>Green API or Whapi.cloud.</strong> These connect through a QR scan to a regular WhatsApp account — quick for small businesses and testing.</li>
</ol>

<h2>Step 5 — Go live (or take the code with you)</h2>
<p>Activate the bot and message your number — the flow you drew answers in real time. Prefer to run everything on your own server? <a href="/export-whatsapp-bot-code">Export the bot as a ZIP</a> of Node.js + Express code and deploy it anywhere. The exported bot is standalone and keeps working even if you never open FlowBot again.</p>

<h2>How much does a WhatsApp bot cost?</h2>
<p>Building the bot with FlowBot is free. Running it costs only what your provider charges: Meta's Cloud API gives each number 1,000 free service messages a month and then bills per delivered message, priced by category and by the recipient's country; Twilio charges per message; Green API and Whapi.cloud sell monthly plans. Most small businesses can run a support bot for free or nearly free.</p>
</article>`,
  faqs: [
    {
      q: "Can I make a WhatsApp bot without the Business API?",
      a: "Yes — providers like Green API and Whapi.cloud connect to a normal WhatsApp account via QR code, which is fine for small-scale use and testing. For production customer support at scale, Meta's official WhatsApp Cloud API is the recommended route.",
    },
    {
      q: "How long does it take to build a WhatsApp bot?",
      a: "With a template, about 10 minutes: load it, edit the text and menu options, test in the simulator, connect a provider. A custom flow with bookings, catalogs and branching typically takes an hour or two.",
    },
    {
      q: "Do WhatsApp bots need approval from Meta?",
      a: "Your Meta Cloud API app needs a WhatsApp Business account, and business-initiated message templates require approval. Replies to users who message you first (service conversations) don't need template approval, which is what most support bots use.",
    },
    {
      q: "Can the bot hand over to a human?",
      a: "Yes — FlowBot has Human Handoff and Goodbye/Handoff blocks, plus business-hours routing so the bot can answer after hours and let staff take over during the day.",
    },
  ],
};

const RESTAURANTS = {
  path: "/whatsapp-bot-for-restaurants",
  crumb: "WhatsApp bot for restaurants",
  priority: "0.8",
  changefreq: "monthly",
  title: "WhatsApp Bot for Restaurants — Free Ordering & Menu Chatbot",
  desc: "Create a free WhatsApp ordering bot for your restaurant: digital menu, order taking, table reservations, delivery status and FAQs. Start from FlowBot's ready restaurant template.",
  h1: "A WhatsApp ordering bot for your restaurant — free",
  body: `
<article class="doc">
<h1>A WhatsApp ordering bot for your restaurant — free</h1>
<p class="lead">Your customers already use WhatsApp to ask "are you open?", "what's on the menu?" and "where's my order?". A restaurant WhatsApp bot answers instantly, takes orders and reservations, and frees your staff during rush hour. With <a href="/">FlowBot</a> you can build one visually, free, starting from a working template.</p>

<h2>What a restaurant WhatsApp bot can do</h2>
<div class="grid">
  <div class="card"><h3>📋 Digital menu</h3><p>Send your menu as a numbered list or a mini catalog with prices — customers reply with a number to order.</p></div>
  <div class="card"><h3>🛵 Order taking</h3><p>Collect the dish, quantity, address and phone number into variables, confirm the total, and notify your kitchen.</p></div>
  <div class="card"><h3>🪑 Table reservations</h3><p>An appointment-booking block collects date, time and party size, then sends a confirmation message.</p></div>
  <div class="card"><h3>⏰ Business hours</h3><p>Route conversations differently when you're closed — take pre-orders at night, hand off to staff at lunch.</p></div>
  <div class="card"><h3>❓ FAQ auto-replies</h3><p>Veg options, delivery radius, parking, UPI payment — answered instantly from keywords.</p></div>
  <div class="card"><h3>⭐ Feedback &amp; ratings</h3><p>A CSAT block asks for a 1–5 rating after the order and saves the score.</p></div>
</div>

<h2>Start from the Spice Villa template</h2>
<p>FlowBot includes a complete restaurant bot — <em>Spice Villa Restaurant</em> — with a welcome message, dish menu with prices, order collection, delivery FAQs and a goodbye handoff. Load it in the <a href="/app">builder</a>, swap in your dishes and prices, test the conversation in the simulator, and connect your WhatsApp number via Meta Cloud API, Twilio, Green API or Whapi.cloud. The whole process is drag-and-drop; see the <a href="/how-to-make-a-whatsapp-bot">step-by-step guide</a>.</p>

<h2>Why restaurants pick FlowBot</h2>
<p>It's genuinely free, there's no per-message markup on top of your provider, and if you ever want to move the bot in-house you can <a href="/export-whatsapp-bot-code">export the full source code</a> and run it on your own server. Orders follow the exact flow you drew — deterministic, with no AI improvising prices or availability.</p>
</article>`,
  faqs: [
    {
      q: "Can customers order food directly through the WhatsApp bot?",
      a: "Yes. The bot shows your menu, collects the items, quantity and delivery address into variables, confirms the order back to the customer, and can call your systems through the HTTP Request block or send a payment link.",
    },
    {
      q: "Does the bot handle table reservations too?",
      a: "Yes — the Appointment Booking and Booking Confirm blocks collect date, time and party size and send a confirmation, all inside the same flow as your menu and FAQs.",
    },
    {
      q: "What does a restaurant WhatsApp bot cost?",
      a: "FlowBot is free. You only pay your WhatsApp provider's message costs — with Meta's Cloud API, replies to customers who message you first fall under the free service-conversation tier, so a typical restaurant bot runs at little to no cost.",
    },
    {
      q: "Can I take payments in the bot?",
      a: "You can send payment links (UPI, Stripe, Razorpay or any URL) with the Payment Link block. Customers pay in the browser and the flow continues with a confirmation.",
    },
  ],
};

const HOTELS = {
  path: "/whatsapp-bot-for-hotels",
  crumb: "WhatsApp bot for hotels",
  priority: "0.8",
  changefreq: "monthly",
  title: "WhatsApp Bot for Hotels — Free Concierge & Booking Chatbot",
  desc: "Build a free hotel WhatsApp bot: room bookings, check-in info, room service, local tips and 24/7 guest FAQs. FlowBot includes a ready 77-block hotel concierge template.",
  h1: "A WhatsApp concierge for your hotel — free",
  body: `
<article class="doc">
<h1>A WhatsApp concierge for your hotel — free</h1>
<p class="lead">Guests message hotels at all hours — booking questions before arrival, Wi-Fi passwords at midnight, late checkout at 7am. A hotel WhatsApp bot answers instantly in the app guests already have, and hands off to your front desk when a human is needed. <a href="/">FlowBot</a> lets you build one for free, starting from a complete 77-block hotel template.</p>

<h2>What a hotel WhatsApp bot handles</h2>
<div class="grid">
  <div class="card"><h3>🛏️ Room enquiries &amp; booking</h3><p>Show room types with prices, collect dates and guest counts, and confirm reservations with a booking block.</p></div>
  <div class="card"><h3>🧾 Pre-arrival info</h3><p>Check-in times, directions, parking, ID requirements — answered automatically before the guest asks reception.</p></div>
  <div class="card"><h3>🍽️ Room service</h3><p>A menu flow takes in-room dining orders and forwards them to the kitchen.</p></div>
  <div class="card"><h3>🗺️ Local recommendations</h3><p>Restaurants, sights and transport tips served from a keyword FAQ, with map links.</p></div>
  <div class="card"><h3>🌐 Multilingual guests</h3><p>A language router sends guests down English/Hindi/other branches from the first message.</p></div>
  <div class="card"><h3>🤝 Front-desk handoff</h3><p>Anything the bot can't answer is routed to staff, with business-hours logic for the night shift.</p></div>
</div>

<h2>Start from the Hotel Paradise template</h2>
<p>The built-in <em>Hotel Paradise</em> template is a full 77-block concierge: welcome and language routing, room catalog with prices, booking collection, room service menu, housekeeping requests, local tips, FAQs and feedback. Load it in the <a href="/app">builder</a>, replace the copy with your hotel's details, test in the simulator, and connect your number — see <a href="/how-to-make-a-whatsapp-bot">how to go live</a>.</p>

<h2>Why hotels pick FlowBot</h2>
<p>Deterministic flows mean the bot never invents room rates or availability — it says exactly what you configured. It's free to build and run beyond provider message costs, and you can <a href="/export-whatsapp-bot-code">export the bot's code</a> to host on the hotel's own infrastructure if your IT team prefers.</p>
</article>`,
  faqs: [
    {
      q: "Can guests book rooms through the WhatsApp bot?",
      a: "Yes. The bot shows room types and prices, collects dates and guest details into variables, and confirms the booking. Through the HTTP Request block it can also push the reservation into your PMS or a Google Sheet endpoint.",
    },
    {
      q: "Can the bot answer in multiple languages?",
      a: "Yes — the Language Router block asks the guest's preferred language up front and routes them down separate branches, so you fully control the wording in each language.",
    },
    {
      q: "What happens when the bot can't answer?",
      a: "The Human Handoff block notifies your front desk and tells the guest a person will reply, and Business Hours logic can behave differently overnight versus during the day.",
    },
    {
      q: "Is the hotel template really free?",
      a: "Yes — all FlowBot templates, including the 77-block hotel concierge, are free to load, edit, simulate, launch and even export as source code.",
    },
  ],
};

const ECOMMERCE = {
  path: "/whatsapp-bot-for-ecommerce",
  crumb: "WhatsApp bot for online stores",
  priority: "0.8",
  changefreq: "monthly",
  title: "WhatsApp Bot for E-commerce — Free Store & Order-Tracking Chatbot",
  desc: "Create a free WhatsApp bot for your online store: product catalog, product search, order tracking, cart recovery, payment links and support FAQs. Ready template included.",
  h1: "A WhatsApp sales bot for your online store — free",
  body: `
<article class="doc">
<h1>A WhatsApp sales bot for your online store — free</h1>
<p class="lead">"Where is my order?" is half of every store's support inbox. A WhatsApp e-commerce bot answers it instantly, shows your catalog, recovers abandoned carts and sends payment links — inside the chat app your buyers check fifty times a day. <a href="/">FlowBot</a> gives you all of it free, with a working store template.</p>

<p>Want to see what customers experience? Try the <a href="/whatsapp-mini-store">interactive WhatsApp Mini Store demo</a> — browse products, add items to a cart and walk through a sample checkout.</p>

<h2>Blocks made for selling</h2>
<div class="grid">
  <div class="card"><h3>🛍️ Product cards &amp; catalog</h3><p>Show products with price, description and link — as single deal-of-the-day cards or a browsable mini catalog.</p></div>
  <div class="card"><h3>🔎 Product search</h3><p>Customers type "sneakers" and the bot matches keywords to your catalog and replies with the right product.</p></div>
  <div class="card"><h3>🧾 Order status &amp; tracking</h3><p>Collect the order ID and reply with status and a tracking link — or fetch live status from your API with the HTTP Request block.</p></div>
  <div class="card"><h3>🛒 Cart recovery</h3><p>Nudge shoppers who didn't finish checkout with a reminder and a coupon code block.</p></div>
  <div class="card"><h3>💳 Payment links</h3><p>Send UPI, Razorpay, Stripe or any payment URL at the right step of the conversation.</p></div>
  <div class="card"><h3>↩️ Returns &amp; shipping FAQs</h3><p>Return Policy and Shipping Info blocks answer the questions that flood your inbox after every sale.</p></div>
</div>

<h2>Connect Shopify to your WhatsApp automation</h2>
<p>If your catalogue and orders already live in Shopify, FlowBot's <a href="/shopify-whatsapp-integration">Shopify integration</a> adds dedicated nodes for product search, product details, inventory lookup, order lookup, order tags and draft orders. You can map the result into a customer conversation or branch on success and error. The integration does not currently mirror the Shopify catalogue into Mini Store or create a Shopify-hosted checkout.</p>

<h2>Start from the TrendKart template</h2>
<p>The built-in <em>TrendKart Online Store</em> template comes with a product catalog, keyword product search, a deal-of-the-day product card, order tracking, return policy answers and a review request. Load it in the <a href="/app">builder</a>, plug in your products and links, test in the simulator, and connect your WhatsApp number — the <a href="/how-to-make-a-whatsapp-bot">step-by-step guide</a> covers going live on Meta, Twilio, Green API or Whapi.</p>

<h2>Why stores pick FlowBot</h2>
<p>No monthly fee and no per-conversation markup — you pay only your provider. Flows are deterministic, so prices and policies are always exactly what you wrote, and the optional AI Reply block (your own API key) can handle open-ended questions without touching your checkout logic. Outgrow the hosted builder? <a href="/export-whatsapp-bot-code">Export the code</a> and run the bot inside your own stack.</p>
</article>`,
  faqs: [
    {
      q: "Can the bot pull live order status from my store?",
      a: "Yes — the HTTP Request block can call your store's API (Shopify, WooCommerce, or your own backend) with the customer's order ID and use the response in the reply message.",
    },
    {
      q: "Can customers browse products inside WhatsApp?",
      a: "Yes. The Mini Catalog block lists products with prices as a numbered menu, Product Cards show one item with description and link, and Product Search matches free-text keywords to your catalog.",
    },
    {
      q: "Does FlowBot support COD and payment links?",
      a: "You can build both: collect address and confirm for cash on delivery, or send a Payment Link block with your UPI/Razorpay/Stripe URL for prepaid orders.",
    },
    {
      q: "How is this different from WhatsApp Business catalog?",
      a: "The native catalog is a static product list. A FlowBot flow is a conversation: it can search, recommend, track orders, recover carts, collect reviews and hand off to support — and you can export the whole thing as code.",
    },
  ],
};

const TEMPLATES = {
  path: "/whatsapp-bot-templates",
  crumb: "WhatsApp bot templates",
  priority: "0.8",
  changefreq: "monthly",
  title: "Free WhatsApp Chatbot Templates — Restaurant, Hotel, Store, Bank",
  desc: "Six free, complete WhatsApp chatbot templates: restaurant ordering, hotel concierge (77 blocks), online store, bank assistant, chess academy and gym. Load, edit, simulate and launch.",
  h1: "Free WhatsApp chatbot templates",
  body: `
<article class="doc">
<h1>Free WhatsApp chatbot templates</h1>
<p class="lead">Every FlowBot template is a complete, working bot — not a skeleton. Load one into the <a href="/app">builder</a> with a click, swap the text and products for your own, test it in the live simulator, and launch. All templates are free, and you can <a href="/export-whatsapp-bot-code">export any of them as source code</a>.</p>

<h2>The templates</h2>
<div class="grid">
  <div class="card"><h3>🍛 Spice Villa Restaurant</h3><p>Dish menu with prices, order collection with address, delivery FAQs, feedback. The fastest way to a <a href="/whatsapp-bot-for-restaurants">restaurant ordering bot</a>.</p><p><a href="/whatsapp-bot-templates/spice-villa-restaurant">Try this template →</a></p></div>
  <div class="card"><h3>🏨 Hotel Paradise</h3><p>A 77-block concierge: room catalog, bookings, room service, local tips, language routing, front-desk handoff. See <a href="/whatsapp-bot-for-hotels">hotel bots</a>.</p><p><a href="/whatsapp-bot-templates/hotel-paradise-concierge">Try this template →</a></p></div>
  <div class="card"><h3>🛍️ TrendKart Online Store</h3><p>Product catalog, keyword search, deal card, order tracking, returns policy, review requests. See <a href="/whatsapp-bot-for-ecommerce">e-commerce bots</a>.</p><p><a href="/whatsapp-bot-templates/trendkart-online-store">Try this template →</a></p></div>
  <div class="card"><h3>🏦 SafeBank Assistant</h3><p>Balance/branch FAQs, secure-tone messaging, lead qualification for loans, human handoff for sensitive queries.</p><p><a href="/whatsapp-bot-templates/safebank-assistant">Try this template →</a></p></div>
  <div class="card"><h3>♟️ GrandMaster Chess Academy</h3><p>Course catalog with prices, batch booking, trial-class collection — a pattern that fits any classes or coaching business.</p><p><a href="/whatsapp-bot-templates/grandmaster-chess-academy">Try this template →</a></p></div>
  <div class="card"><h3>🏋️ PowerFit Gym</h3><p>Free-trial booking, membership plans with payment, class timings, location and trainer handoff — for gyms and fitness studios.</p><p><a href="/whatsapp-bot-templates/powerfit-gym">Try this template →</a></p></div>
</div>

<h2>Make it yours</h2>
<p>Templates are ordinary flows — every block can be edited, rewired or deleted, and you can add any of the 40+ built-in blocks or your own <em>Block Lab</em> creations. If none of these fit, describe your business to the AI Builder and get a custom flowchart drafted in seconds, or start from the <a href="/how-to-make-a-whatsapp-bot">step-by-step guide</a>.</p>
</article>`,
  faqs: [
    {
      q: "Are the templates really free to use commercially?",
      a: "Yes — load them, rebrand them, launch them for your business, and even export the generated source code. There are no template fees or locked tiers.",
    },
    {
      q: "Can I combine two templates?",
      a: "You can copy patterns between flows — for example, add the store template's order-tracking branch to the restaurant bot. Blocks are freely editable, so nothing is locked.",
    },
    {
      q: "Do templates work with any provider?",
      a: "Yes. A template is just a flow; when you activate the bot you can connect it to Meta WhatsApp Cloud API, Twilio, Green API or Whapi.cloud.",
    },
  ],
};

const EXPORT = {
  path: "/export-whatsapp-bot-code",
  crumb: "Export WhatsApp bot code",
  priority: "0.8",
  changefreq: "monthly",
  title: "Export Your WhatsApp Bot as Code — Node.js ZIP, Self-Hosted, Free",
  desc: "FlowBot turns your visual WhatsApp bot into a standalone Node.js + Express project you download as a ZIP. Self-host it anywhere, no lock-in, no subscription — free.",
  h1: "Design visually. Download the code. Own your bot.",
  body: `
<article class="doc">
<h1>Design visually. Download the code. Own your bot.</h1>
<p class="lead">Most chatbot platforms keep your bot hostage: the flow lives in their cloud, behind their subscription, forever. <a href="/">FlowBot</a> does the opposite — one click exports your whole WhatsApp bot as a ZIP of clean <strong>Node.js + Express</strong> source code that runs on any server you like.</p>

<h2>What's inside the ZIP</h2>
<ul>
  <li><strong>A standalone Express server</strong> with webhook endpoints wired for your provider (Meta Cloud API, Twilio, Green API or Whapi.cloud).</li>
  <li><strong>Your flow, compiled to plain code</strong> — every block you drew becomes readable logic: menus, branches, variables, API calls, payment links.</li>
  <li><strong>A deterministic session engine</strong> that tracks each customer's place in the conversation.</li>
  <li><strong>package.json and setup instructions</strong> — <code>npm install</code>, set your provider credentials, <code>npm start</code>.</li>
</ul>

<h2>Why exporting matters</h2>
<p>Owning the code means <strong>no lock-in</strong> (cancel nothing — there's nothing to cancel), <strong>no per-message platform markup</strong> (you pay only your provider), <strong>real customization</strong> (your developers can extend the generated code with anything Node.js can do), and <strong>compliance freedom</strong> (host in your own country, VPC or on-prem box — useful for banks and healthcare).</p>

<h2>How to export your bot</h2>
<ol class="steps">
  <li>Build or load a bot in the <a href="/app">free builder</a> — start from a <a href="/whatsapp-bot-templates">template</a> if you like.</li>
  <li>Test the conversation in the live simulator until it behaves exactly right.</li>
  <li>Click <em>Export code</em> — you get a ZIP with the complete project.</li>
  <li>Deploy it on Railway, Render, a VPS, or your own hardware; point your provider's webhook at it, and it's live.</li>
</ol>
<p>You can keep using the visual builder as your editor: tweak the flow, re-export, redeploy. Or fork the code and never look back — it's yours either way.</p>
</article>`,
  faqs: [
    {
      q: "What language is the exported bot written in?",
      a: "JavaScript — a standalone Node.js project using Express for the webhook server. It has minimal dependencies and runs anywhere Node 18+ runs.",
    },
    {
      q: "Does the exported bot still need FlowBot to run?",
      a: "No. The ZIP is fully self-contained: your flow, the session engine and the provider webhook are all compiled into the project. FlowBot's servers are not involved at runtime.",
    },
    {
      q: "Can my developer modify the exported code?",
      a: "Yes, that's the point — the generated code is plain, readable JavaScript. Add database calls, custom integrations, logging, anything. It's a normal Node.js codebase after export.",
    },
    {
      q: "Is code export a paid feature?",
      a: "No. Export is free, like the rest of FlowBot.",
    },
  ],
};

const ALTERNATIVES = {
  path: "/alternatives",
  crumb: "Free alternative to ManyChat, Wati & Landbot",
  priority: "0.8",
  changefreq: "monthly",
  title: "Free Alternative to ManyChat, Wati & Landbot for WhatsApp Bots",
  desc: "Looking for a free WhatsApp bot builder? Compare FlowBot with ManyChat, Wati and Landbot: pricing, code export, provider choice and lock-in — and what each tool is best at.",
  h1: "A free alternative to ManyChat, Wati and Landbot — for WhatsApp",
  body: `
<article class="doc">
<h1>A free alternative to ManyChat, Wati and Landbot — for WhatsApp</h1>
<p class="lead">ManyChat, Wati and Landbot are polished platforms — but for WhatsApp specifically, their useful tiers are paid, and your bot lives in their cloud. <a href="/">FlowBot</a> takes a different deal: the builder is free, you bring your own WhatsApp provider, and you can export your bot's full source code at any time. Here's an honest comparison.</p>

<h2>The short version</h2>
<div class="tablewrap">
<table>
  <tr><th></th><th>FlowBot</th><th>ManyChat</th><th>Wati</th><th>Landbot</th></tr>
  <tr><td>WhatsApp on the free tier</td><td>Yes — bring your own provider</td><td>No — WhatsApp needs the paid Pro plan</td><td>No — subscription platform</td><td>Limited trial chats</td></tr>
  <tr><td>Visual flow builder</td><td>Yes (flowchart canvas)</td><td>Yes</td><td>Yes</td><td>Yes</td></tr>
  <tr><td>Export bot as source code</td><td><strong>Yes — full Node.js ZIP</strong></td><td>No</td><td>No</td><td>No</td></tr>
  <tr><td>Provider choice</td><td>Meta, Twilio, Green API, Whapi</td><td>Built-in WhatsApp channel</td><td>Built on WhatsApp Business API</td><td>Built-in channels</td></tr>
  <tr><td>Best at</td><td>Free WhatsApp bots you own</td><td>Instagram/Facebook marketing automation</td><td>WhatsApp marketing &amp; team inbox at scale</td><td>Web + WhatsApp chat funnels</td></tr>
</table>
</div>
<p style="font-size:13.5px;color:#5b7466">Competitor plans and pricing change — always check their sites for current details. Summary reflects publicly available plan information as of mid-2026.</p>

<h2>When FlowBot is the right choice</h2>
<p>Pick FlowBot if you want a <strong>WhatsApp bot without a monthly platform fee</strong>, you're comfortable connecting your own provider account (a 10-minute job — <a href="/how-to-make-a-whatsapp-bot">guide here</a>), and you value an exit route: the <a href="/export-whatsapp-bot-code">code export</a> means you can leave the platform and keep the bot. It's also the better fit when flows must be deterministic — orders, bookings and bank-style FAQs run exactly as drawn, with AI strictly optional and powered by your own key.</p>

<h2>When the others are the right choice</h2>
<p>Pick <strong>ManyChat</strong> if your automation lives mainly on Instagram and Facebook and WhatsApp is a side channel. Pick <strong>Wati</strong> if you need a shared team inbox, broadcast campaigns and marketing tooling around the WhatsApp Business API and the subscription pays for itself. Pick <strong>Landbot</strong> if website chat funnels are your priority and WhatsApp is one of several channels. FlowBot focuses on one thing: building WhatsApp bots you fully own.</p>

<h2>Compare FlowBot with a specific tool</h2>
<p>Weighing one platform in particular? Read the head-to-head:
<a href="/wati-alternative">vs Wati</a>,
<a href="/aisensy-alternative">vs AiSensy</a>,
<a href="/interakt-alternative">vs Interakt</a>,
<a href="/manychat-alternative">vs ManyChat</a>,
<a href="/landbot-alternative">vs Landbot</a>,
<a href="/gallabox-alternative">vs Gallabox</a> — or see the
<a href="/whatsapp-bot-comparisons">full comparison hub</a>.</p>

<h2>Migrating is low-risk</h2>
<p>Because FlowBot is free and works in guest mode, you can rebuild your current bot's flow in an afternoon and run it side-by-side before switching anything. Start from a <a href="/whatsapp-bot-templates">template</a> close to your use case, or paste your bot's script into the AI Builder and edit the flowchart it drafts.</p>
</article>`,
  faqs: [
    {
      q: "Is FlowBot completely free while ManyChat and Wati are paid?",
      a: "FlowBot's builder, templates, simulator and code export are free; you pay only your WhatsApp provider's message costs. ManyChat's WhatsApp channel requires its paid Pro plan, and Wati is a subscription platform. Their prices change, so check their sites for current numbers.",
    },
    {
      q: "What do I give up by choosing FlowBot?",
      a: "FlowBot doesn't include a team inbox, broadcast campaign tooling or Instagram/Facebook channels — it's focused on building and running WhatsApp conversation flows. If you need heavy marketing tooling, a paid platform may serve you better.",
    },
    {
      q: "Can I import my existing bot from another platform?",
      a: "There's no one-click importer, but flows rebuild quickly: describe your existing bot to the AI Builder to get a draft flowchart, then refine it on the canvas and verify in the simulator.",
    },
  ],
};

// Targets the "bot flow builder" / "chatbot flow builder" query cluster —
// the first non-brand queries Search Console showed us impressions for.
const FLOW_BUILDER = {
  path: "/chatbot-flow-builder",
  crumb: "Chatbot flow builder",
  priority: "0.9",
  changefreq: "monthly",
  title: "Chatbot Flow Builder — Free Drag & Drop Bot Flows | FlowBot",
  desc: "FlowBot is a free bot flow builder: design chatbot conversations as flowcharts, test them in a live simulator, launch on WhatsApp or your website, and see exactly where users drop off — no code, no trial limits.",
  h1: "The free chatbot flow builder — draw the conversation, ship the bot",
  body: `
<article class="doc">
<h1>The free chatbot flow builder — draw the conversation, ship the bot</h1>
<p class="lead">A <strong>chatbot flow builder</strong> lets you design a bot the way you'd sketch it on a whiteboard: boxes for what the bot says, arrows for where the conversation goes next. <a href="/">FlowBot</a> is a free, browser-based bot flow builder for WhatsApp and website chat — you drag blocks onto a canvas, wire them together, test the flow live, and launch it on a real number. No code, no signup to try it.</p>

<h2>What is a bot flow builder?</h2>
<p>Chat conversations are really flowcharts: a greeting leads to a menu, each menu option leads to an answer, an FAQ loop, a booking form or a human handoff. A flow builder makes that structure visual and editable. Instead of programming <code>if/else</code> chains, you see the whole conversation at a glance — every branch, every dead end — and change it by dragging a wire. FlowBot keeps the runtime deterministic too: the flow you draw is exactly what runs in production, so the bot never improvises unless you explicitly add an AI block with your own key.</p>

<h2>How FlowBot's flow canvas works</h2>
<ul>
  <li><strong>40+ ready blocks.</strong> Menus, quick replies, FAQ keyword loops, collect email/phone/address, product catalogs, order status, appointment booking, CSAT ratings, business-hours routing, payment links, HTTP requests to your own API, human handoff and more.</li>
  <li><strong>Branching with ports.</strong> Blocks like menus and conditions have one output dot per option — wire each to a different path. Every rating of a CSAT block can branch differently.</li>
  <li><strong>Variables everywhere.</strong> Anything a customer types can be saved as <code>{name}</code>, <code>{order_id}</code> and reused in later messages. If a block needs a variable nobody collected yet, the bot asks for it automatically.</li>
  <li><strong>Custom blocks (Block Lab).</strong> Chain simple steps — say, ask, set, call an API, branch — into your own reusable block when the built-ins don't cover a feature.</li>
  <li><strong>AI drafts, you edit.</strong> Describe the bot in a sentence and the AI Builder draws a complete flowchart on the canvas (using your own LLM key). You stay in control of every block it created.</li>
</ul>

<h2>Test, launch, measure — in the same tool</h2>
<p>The built-in simulator runs the exact same engine as production, so you can click through every branch before going live. Launching takes one panel: connect <a href="/meta-whatsapp-cloud-api-setup">Meta's WhatsApp Cloud API</a>, Twilio, Green API or Whapi.cloud — or skip WhatsApp entirely and <a href="/docs">embed the bot as a chat widget on your website</a>.</p>
<p>Once the bot is live, the flow builder becomes an analytics surface: toggle the <strong>funnel overlay</strong> and every block on the canvas shows how many real conversations reached it in the last 30 days — so you see exactly where people drop off and which menu options nobody picks. A live <strong>inbox</strong> shows every conversation as it happens, and you can take over from the bot mid-chat and reply yourself when a customer needs a human.</p>

<h2>Your flow is code you can take with you</h2>
<p>Most flow builders lock your work inside their platform. FlowBot does the opposite: <a href="/export-whatsapp-bot-code">export any flow as a standalone Node.js project</a> — the flowchart JSON plus the same engine that runs it — and host it anywhere, free forever. The visual flow and the running bot are never out of sync, because they're the same thing.</p>

<h2>Start from a template, not a blank canvas</h2>
<p>Load a <a href="/whatsapp-bot-templates">ready-made template</a> — restaurant ordering, hotel concierge, e-commerce support, lead capture — and reshape the flow to fit your business. Or follow the <a href="/how-to-make-a-whatsapp-bot">step-by-step guide</a> from blank canvas to live bot.</p>
</article>`,
  faqs: [
    {
      q: "What is a chatbot flow builder?",
      a: "A visual editor where a bot's conversation is designed as a flowchart: blocks for messages, menus and questions, wires for where each answer leads. It replaces coding if/else logic with drag-and-drop, so non-developers can build and change bots.",
    },
    {
      q: "Is FlowBot's flow builder really free?",
      a: "Yes — designing flows, the simulator, templates, the website widget, analytics and code export are free. You only pay whatever your WhatsApp provider charges for messages (Meta's Cloud API has a free tier for service conversations).",
    },
    {
      q: "Can I build a bot flow without writing code?",
      a: "Yes. Every block is configured with plain-text fields, and branching is done by dragging wires. Code only appears if you want it: any flow can be exported as a Node.js project to self-host.",
    },
    {
      q: "Does the flow builder show where users drop off?",
      a: "Yes — the funnel overlay displays, on each block of the canvas, how many conversations reached it in the last 30 days, so you can spot the exact step where people abandon the flow and fix it.",
    },
  ],
};

// Freelancers/agencies: people who build and sell bots to clients.
const FREELANCERS = {
  path: "/whatsapp-bots-for-clients",
  crumb: "WhatsApp bots for clients",
  priority: "0.9",
  changefreq: "monthly",
  title: "Build WhatsApp Bots for Clients — Free Tool for Freelancers",
  desc: "Freelancers and agencies: build WhatsApp bots for clients with zero platform cost, demo them with a live share link, then hand over the full source code — or host it and charge a retainer.",
  h1: "Build WhatsApp bots for clients — keep 100% of what you charge",
  body: `
<article class="doc">
<h1>Build WhatsApp bots for clients — keep 100% of what you charge</h1>
<p class="lead">Most bot platforms take a monthly cut of every client you onboard — your margin funds their subscription. <a href="/">FlowBot</a> is a free builder, so a client bot costs you <strong>nothing to build and nothing per month</strong>: design it as a flowchart, demo it with a live link, launch it on the client's own WhatsApp number, and deliver the source code as the hand-off. Whatever you charge is yours.</p>

<h2>The freelancer workflow, end to end</h2>
<ol class="steps">
  <li><strong>Draft in minutes.</strong> Start from a <a href="/whatsapp-bot-templates">template</a> close to the client's business — restaurant, store, clinic, hotel — or describe the brief to the AI Builder and edit the flowchart it draws.</li>
  <li><strong>Demo without a meeting.</strong> Every bot gets a public <em>share page</em>: the client opens one link, sees the flowchart, and chats with the bot live in their browser. No account, no screen-share, no "imagine it works".</li>
  <li><strong>Launch on the client's number.</strong> Connect <em>their</em> Meta Cloud API, Twilio, Green API or Whapi account in the activation panel — message costs bill straight to the client, never through you.</li>
  <li><strong>Hand over (or host).</strong> Deliverable option A: <a href="/export-whatsapp-bot-code">export the bot as a Node.js project</a> and hand the client code they fully own — a deliverable platforms can't match. Option B: keep it running yourself and charge a monthly care retainer.</li>
</ol>

<h2>Why clients say yes faster</h2>
<ul>
  <li><strong>No platform fee to explain.</strong> Your quote covers your work — not a third-party subscription the client resents in month three.</li>
  <li><strong>The bot is theirs.</strong> "You'll own the full source code" wins deals against agencies pitching locked platforms. There's a <a href="/whatsapp-bot-comparisons">comparison hub</a> you can send skeptical clients.</li>
  <li><strong>Website widget included.</strong> The same flow embeds on the client's site with one script tag — two deliverables from one build.</li>
  <li><strong>Numbers to report.</strong> The funnel overlay shows how many conversations reached each block, and the analytics panel gives 30-day totals — screenshot-ready for your monthly client report.</li>
</ul>

<h2>Scaling past the first client</h2>
<p>Flows are independent — build each client's bot in its own flow, reuse your best blocks via <em>Block Lab</em> (your custom blocks work in every project), and keep a private library of template flows you clone per niche. When a client outgrows the setup, the code export means the upgrade path is a migration, not a rebuild.</p>
</article>`,
  faqs: [
    {
      q: "Can I white-label bots built with FlowBot?",
      a: "The exported code is plain Node.js with no FlowBot branding, phone-home or license strings — deliver it under your own name. The hosted share page shows FlowBot chrome, so for a fully branded demo, host the exported bot or embed the widget on your own domain.",
    },
    {
      q: "How do freelancers usually charge for WhatsApp bots?",
      a: "Common models: a fixed build fee (often $160–$1,080, or ₹15k–₹1L, depending on scope), plus either a monthly retainer if you host and maintain it, or a larger one-time fee if you hand over the exported code. Since FlowBot is free, everything above provider message costs is margin.",
    },
    {
      q: "Do my clients need a FlowBot account?",
      a: "No. Clients interact with the demo share link and their own WhatsApp number. Only you use the builder. If a client later wants to self-serve, hand them the flow or the exported project.",
    },
    {
      q: "Whose WhatsApp provider account should the bot run on?",
      a: "The client's — connect their Meta/Twilio/Green/Whapi credentials so message billing and the number belong to them. That keeps you out of their billing path and makes hand-offs clean.",
    },
  ],
};

// Developers: FlowBot as a code generator / boilerplate killer.
const DEVELOPERS = {
  path: "/whatsapp-bot-for-developers",
  crumb: "WhatsApp bots for developers",
  priority: "0.9",
  changefreq: "monthly",
  title: "WhatsApp Bot Builder for Developers — Export Real Node.js Code",
  desc: "A dev tool, not a walled garden: design WhatsApp bot flows visually, then export a standalone Node.js + Express project — deterministic engine, webhook handlers, .env config. MIT-clean, self-host anywhere.",
  h1: "The WhatsApp bot builder that exports real code",
  body: `
<article class="doc">
<h1>The WhatsApp bot builder that exports real code</h1>
<p class="lead">Writing a WhatsApp bot from scratch means webhook plumbing, provider payload parsing, session state, reply formatting — a day of boilerplate before the first useful reply. <a href="/">FlowBot</a> treats the visual canvas as a <strong>code generator</strong>: design the conversation as a flowchart, test it, then export a standalone Node.js + Express project you own and extend. No SDK lock-in, no phone-home, no platform runtime.</p>

<h2>What's in the exported ZIP</h2>
<ul>
  <li><code>server.js</code> — the complete bot: your flow as data, the deterministic engine that interprets it, and the webhook endpoint for your provider (Twilio TwiML, Meta Graph API, Green API or Whapi REST).</li>
  <li><code>package.json</code> — minimal dependencies, <code>npm start</code> and you're live on any Node 18+ host.</li>
  <li><code>.env.example</code> + <code>README.md</code> — provider credentials, PORT config, and deploy notes (Render, Railway, a VPS, anywhere).</li>
</ul>
<p>The exported engine is the <em>same</em> engine that runs in FlowBot's simulator and hosted webhooks — behavior is identical by construction, so what you tested is what ships.</p>

<h2>Built for integration, not isolation</h2>
<ul>
  <li><strong>HTTP Request block.</strong> Call your own API mid-flow — <code>{vars}</code> interpolate into URL, headers and body; pick a field from the JSON response into a session variable and branch on failure.</li>
  <li><strong>Custom blocks.</strong> Chain say / ask / set / api / choice steps into reusable components — effectively writing functions visually, including API calls with error paths.</li>
  <li><strong>Deterministic by default.</strong> The engine interprets exactly the flowchart JSON. AI enters only where you place an AI block, scoped to that block, on your own Anthropic/OpenAI/Gemini key.</li>
  <li><strong>Sessions in Postgres</strong> on the hosted version; the exported bot keeps state in-process by default — swap in your own store if you need multi-instance.</li>
</ul>

<h2>Why not just write it by hand?</h2>
<p>You can — the export shows you exactly what you'd have written. FlowBot earns its place as the <em>spec + boilerplate layer</em>: product people edit the flowchart, you review the diff of the flow JSON, and nobody re-implements "menu with three options that collects a phone number" for the fifth time. When requirements outgrow the canvas, export and keep coding — the flow JSON and engine are plain, readable JavaScript, not a proprietary bytecode.</p>

<h2>Webhook architecture (hosted mode)</h2>
<p>Each activated bot gets its own endpoint per provider — <code>/whatsapp/:id</code> (Twilio), <code>/meta/webhook/:id</code> (Cloud API with verify-token handshake), <code>/green/webhook/:id</code>, <code>/whapi/webhook/:id</code>. Incoming payloads are normalized to <code>{from, text}</code>, run through the engine against the stored session, and replies fan out via the provider's send API. The <a href="/docs">docs</a> cover each provider's setup.</p>
</article>`,
  faqs: [
    {
      q: "Does the exported bot depend on FlowBot at runtime?",
      a: "No — the ZIP is a standalone Node.js + Express project with its own engine copy. It never calls FlowBot's servers, works offline from the platform, and keeps running if FlowBot disappears tomorrow.",
    },
    {
      q: "Can I modify the exported code?",
      a: "Yes, that's the point — it's readable JavaScript: the flow as a JSON structure plus an interpreter function. Add routes, swap the session store, wire in your logger; it's your codebase after export.",
    },
    {
      q: "Which languages does the export support?",
      a: "Node.js (Express). The flow itself is plain JSON, so porting the interpreter to another language is straightforward if you need to — the engine is a few hundred lines of deterministic logic.",
    },
    {
      q: "How do I call my backend from a flow?",
      a: "Use the HTTP Request block (or an api step in a custom block): method, URL, headers and body support {variable} interpolation, a JSON path picks the response field to store, and a second output port handles errors.",
    },
  ],
};

// Country-based B2B prospect research landing page.
const GLOBAL_LEAD_FINDER = {
  path: "/global-lead-finder",
  crumb: "Columbus Leads",
  priority: "0.95",
  changefreq: "weekly",
  title: "Columbus Leads | B2B Lead Finder with Decision-Maker Contacts",
  desc: "Find B2B leads and the decision-makers behind them — CEOs, founders, directors and managers — cross-checked against free public company registries. Export organized prospect lists to Excel.",
  h1: "Find B2B leads. Discover your next customers.",
  faqs: [
    { q: "What is a global lead finder?", a: "A global lead finder helps sales and growth teams discover potential business customers across countries. Columbus Leads turns target countries and ideal-customer requirements into a research campaign, then organizes discovered leads with source context." },
    { q: "Can Columbus Leads find the CEO, owner or director of a business, not just a generic contact?", a: "Yes. Columbus Leads researches named decision-makers — owners, founders, CEOs, directors and managers — behind each business, and cross-checks those names against free public company registries, such as UK Companies House, in addition to public web research." },
    { q: "Are the decision-maker names verified?", a: "Each decision-maker is labelled Verified, Likely or Unconfirmed depending on how many independent public sources — registry filings, public web mentions, the business's own website — agree on that name and title. A personal email is only shown when it was already published publicly; Columbus Leads never guesses a contact." },
    { q: "How can I find B2B leads online?", a: "Define the businesses you want to reach, choose target countries, and provide a clear SOP or ideal-customer description. Columbus Leads uses that brief to prepare a campaign and research relevant public business information." },
    { q: "Can I find business leads by country?", a: "Yes. Enter one or more target countries when creating a campaign. Describe the industries, company types, buyer roles, locations, and exclusions that matter to your search." },
    { q: "How do I find B2B leads in India or another country?", a: "Choose India or another supported target country in your campaign brief, then define the industries, company types, regions and ideal customer profile you want to research. Results depend on available public sources and the detail in your brief." },
    { q: "Can I find leads for a specific industry or niche?", a: "Yes. Describe the industry, niche, company size, location, business model and buyer profile in your campaign requirements. A focused ideal customer profile helps the research process prioritize more relevant companies." },
    { q: "Can I build a prospect list for my agency or startup?", a: "Agencies, startups, consultants and B2B sales teams can define their target customer profile and use a campaign to research potential business accounts. Review source evidence and validate contact details before outreach." },
    { q: "Is Columbus Leads a prebuilt B2B contact database?", a: "No. Columbus Leads runs brief-led research campaigns and organizes discovered public business information with source context. It does not claim that every company or contact is present in a fixed, pre-verified database." },
    { q: "What information is included in a lead?", a: "Depending on what is publicly available and discovered, campaign records can include a business name, country, website, public email, public phone, source name, source URL, research evidence, and lead score. Not every business publishes every contact field." },
    { q: "Can I export my B2B leads to Excel?", a: "Yes. Download saved leads from a campaign as an Excel workbook, with up to 5,000 rows including business details, public contact fields, source links, research evidence, social profiles, lead score and creation date. Google Maps and buyer-intent research keep their own separate export options." },
    { q: "Do I need an SOP for lead research?", a: "A clear standard operating procedure improves relevance. Include your product or service, ideal customer profile, target industries, countries, company size, buying signals, exclusions, and the evidence you want collected. You can also use the prompt builder to prepare an SOP with ChatGPT." },
    { q: "Does Columbus Leads guarantee verified email addresses?", a: "No. Columbus Leads does not guarantee that every discovered email or phone number is valid or current. Treat public contact details as research leads and verify them before outreach." },
    { q: "Can I pause or resume a lead research campaign?", a: "Campaigns can be paused, resumed, or stopped from the Columbus Leads workspace. Saved leads remain available when research is stopped." },
    { q: "Is Columbus Leads suitable for small businesses and agencies?", a: "It can support founders, sales teams, agencies, consultants, recruiters, and small businesses that need to research potential business customers across markets. Lead quality depends on the clarity of the target profile and available public evidence." },
    { q: "How much does Columbus Leads cost?", a: "Columbus Leads uses prepaid, one-time lead credits — no subscription or per-seat fee. Current packs are $1.10 (₹100) for 200 leads and $5.40 (₹500) for 1,200 leads; always check the product for the latest pricing before purchase." },
  ],
  schema: [{
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Columbus Leads",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: "https://flochatbot.com/global-lead-finder",
    description: "Columbus Leads helps sales teams find B2B leads through country-based, ICP-guided company research with public-source evidence review and Excel exports.",
    featureList: ["Country-based B2B lead research campaigns", "Ideal customer profile and SOP-guided research", "Named decision-maker discovery (CEO, founder, director, manager) cross-checked against free public company registries", "Public business contact and source evidence review", "Campaign progress controls", "Campaign-wide Excel export for up to 5,000 saved leads"]
  }],
  body: `
<style>
body:has(.glf-page) header.site,body:has(.glf-page) footer.site,body:has(.glf-page) .crumbs,body:has(.glf-page) main.wrap>.ctaband{display:none!important}
body:has(.glf-page){background:#f5f8f5}
body:has(.glf-page) main.wrap{width:100%;max-width:1760px;padding:0 clamp(20px,4vw,72px)}
.glf-brandbar{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:18px 0 10px}
.glf-brand{display:flex;align-items:center;gap:11px;color:#10251c;text-decoration:none;font-size:18px;font-weight:900;letter-spacing:-.5px}
.glf-brand small{display:block;margin-top:1px;color:#718177;font-size:10px;font-weight:700;letter-spacing:.3px}
.glf-brand-mark{display:grid;place-items:center;width:38px;height:38px;border-radius:12px;background:#c5ff73;color:#102718;font-size:21px;font-weight:950}
.glf-brandbar nav{display:flex;align-items:center;gap:clamp(12px,2.4vw,30px)}
.glf-brandbar nav a{color:#486052;text-decoration:none;font-size:13px;font-weight:750}
.glf-brandbar nav a:hover{color:#08794c}
.glf-brandbar nav .glf-nav-cta{padding:11px 16px;border-radius:11px;background:#0a3826;color:#fff}
.glf-tagline{margin-top:18px!important;color:#baf56d!important;font-size:12px!important;font-weight:850;letter-spacing:1px;text-transform:uppercase}
@media(max-width:680px){.glf-brandbar{align-items:flex-start;flex-direction:column}.glf-brandbar nav{width:100%;justify-content:space-between;gap:8px;flex-wrap:wrap}.glf-brandbar nav a{font-size:12px}.glf-brandbar nav .glf-nav-cta{padding:9px 12px}}
.glf-page{--glf-ink:#10251c;--glf-muted:#63766c;--glf-green:#08794c;--glf-line:#e4ece7;--glf-soft:#f4f8f5;color:var(--glf-ink);font-family:inherit}
/* Let this landing page use the desktop viewport instead of the site's
   generic 1000px article column. Keep comfortable gutters at every size. */
main.wrap:has(.glf-page){width:100%;max-width:1600px;padding-left:clamp(24px,4.2vw,68px);padding-right:clamp(24px,4.2vw,68px)}
.glf-hero-copy{max-width:760px}
.glf-section-head{max-width:920px}
.glf-page h2{max-width:980px}
.glf-intro{max-width:900px}
@media(min-width:1500px){
  main.wrap:has(.glf-page){max-width:1760px;padding-left:76px;padding-right:76px}
  .glf-hero{grid-template-columns:minmax(0,1.08fr) minmax(480px,.92fr);gap:clamp(48px,5vw,88px);min-height:590px}
  .glf-product{width:100%}
}

.glf-page *{box-sizing:border-box}
.glf-hero{position:relative;isolation:isolate;display:grid;grid-template-columns:minmax(0,1.02fr) minmax(360px,.98fr);gap:clamp(28px,5vw,64px);align-items:center;min-height:530px;padding:clamp(28px,5vw,66px);margin:24px 0 42px;border:1px solid #e0eae3;border-radius:28px;background:radial-gradient(ellipse at 90% 8%,#d9f4e5 0,transparent 38%),linear-gradient(135deg,#f7fbf8 0%,#edf6f0 55%,#e5f3e9 100%);overflow:hidden}
.glf-hero:before{content:"";position:absolute;z-index:-1;width:480px;height:480px;border:1px solid #d8e9dd;border-radius:50%;right:-190px;bottom:-300px;box-shadow:0 0 0 38px #ffffff42,0 0 0 78px #ffffff2e}
.glf-hero-copy{max-width:620px}
.glf-eyebrow{display:inline-flex;align-items:center;gap:9px;color:#08794c;font-size:11px;font-weight:850;letter-spacing:1.5px;text-transform:uppercase}
.glf-eyebrow:before{content:"";width:22px;height:2px;border-radius:3px;background:#16a36a}
.glf-hero h1{max-width:650px;color:#10251c;font-size:clamp(38px,5.2vw,64px);line-height:1.02;letter-spacing:-2.8px;margin:19px 0 18px;font-weight:850}
.glf-hero h1 span{color:#078653}
.glf-hero-copy>p{max-width:570px;color:#526b5d;font-size:17px;line-height:1.8;margin:0}
.glf-hero-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:28px}
.glf-cta{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:50px;padding:0 21px;border-radius:13px;background:#08794c;color:#fff!important;text-decoration:none!important;font-size:14px;font-weight:800;box-shadow:0 10px 22px #08794c2b;transition:transform .18s ease,box-shadow .18s ease,background .18s ease}
.glf-cta:hover{background:#066b42;transform:translateY(-2px);box-shadow:0 14px 28px #08794c38}
.glf-cta-secondary{display:inline-flex;align-items:center;justify-content:center;min-height:50px;padding:0 17px;border:1px solid #d5e3da;border-radius:13px;background:#ffffffb8;color:#244b36!important;text-decoration:none!important;font-size:13px;font-weight:750}
.glf-cta-secondary:hover{background:#fff;border-color:#a9cbb6}
.glf-hero-note{display:flex;align-items:center;gap:9px;margin-top:22px;color:#6b7d73;font-size:11px;line-height:1.5}
.glf-hero-note strong{color:#365745}
.glf-live-dot{width:8px;height:8px;border-radius:50%;background:#18a66a;box-shadow:0 0 0 4px #18a66a20;flex:none}
.glf-product{position:relative;min-width:0;padding:13px;border:1px solid #ffffffc9;border-radius:22px;background:#ffffffa8;box-shadow:0 28px 70px #163e2920,0 4px 14px #163e2910;backdrop-filter:blur(18px);transform:rotateY(-3deg) rotateX(1deg)}
.glf-product-top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 7px 14px}
.glf-product-brand{display:flex;align-items:center;gap:9px;color:#183c2a;font-size:12px;font-weight:850}
.glf-product-mark{width:27px;height:27px;display:grid;place-items:center;border-radius:9px;background:#08794c;color:#fff;font-size:14px}
.glf-product-state{display:inline-flex;align-items:center;gap:6px;padding:6px 9px;border:1px solid #d7eee0;border-radius:99px;background:#effaf3;color:#08794c;font-size:9px;font-weight:800}
.glf-product-state:before{content:"";width:6px;height:6px;border-radius:50%;background:#19a66a}
.glf-product-window{padding:17px;border:1px solid #e7eee9;border-radius:15px;background:#fff}
.glf-product-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.glf-product-heading small{display:block;color:#839188;font-size:9px;font-weight:800;letter-spacing:1px;text-transform:uppercase}
.glf-product-heading strong{display:block;margin-top:5px;color:#173c29;font-size:16px;letter-spacing:-.3px}
.glf-product-heading em{font-style:normal;color:#7c8c82;font-size:10px}
.glf-progress{height:6px;margin:15px 0 17px;border-radius:20px;background:#edf2ee;overflow:hidden}
.glf-progress span{display:block;width:68%;height:100%;border-radius:20px;background:linear-gradient(90deg,#0a8755,#6cc995)}
.glf-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:9px}
.glf-metric{padding:11px 10px;border:1px solid #edf1ee;border-radius:11px;background:#fbfdfb}
.glf-metric small{display:block;color:#849188;font-size:9px}
.glf-metric strong{display:block;margin-top:5px;color:#173c29;font-size:19px;letter-spacing:-.6px}
.glf-table-preview{margin-top:14px;border:1px solid #e8efea;border-radius:12px;overflow:hidden}
.glf-table-preview-head,.glf-table-preview-row{display:grid;grid-template-columns:1.35fr .8fr .8fr;gap:8px;align-items:center;padding:10px 12px;font-size:9px}
.glf-table-preview-head{background:#f7faf8;color:#849188;font-weight:800}
.glf-table-preview-row{border-top:1px solid #eff3f0;color:#4d6457}
.glf-company{display:flex;align-items:center;gap:7px;min-width:0;color:#234b35;font-weight:750}
.glf-company-icon{width:23px;height:23px;display:grid;place-items:center;flex:none;border-radius:7px;background:#e9f6ed;color:#08794c;font-size:10px;font-weight:850}
.glf-source-tag{display:inline-flex;justify-content:center;padding:4px 6px;border-radius:99px;background:#edf8f1;color:#08794c;font-size:8px;font-weight:800;white-space:nowrap}
.glf-product-foot{display:flex;justify-content:space-between;gap:10px;padding:12px 5px 2px;color:#829087;font-size:9px}
.glf-section{padding:34px 0}
.glf-section-head{max-width:720px;margin-bottom:22px}
.glf-kicker{color:#078653;font-size:10px;font-weight:900;letter-spacing:1.5px;text-transform:uppercase}
.glf-page h2{max-width:760px;color:#142c20;font-size:clamp(27px,3.6vw,40px);line-height:1.12;letter-spacing:-1.35px;margin:10px 0 12px}
.glf-intro{max-width:760px;color:#617469;font-size:15px;line-height:1.8;margin:0}
.glf-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:24px}
.glf-card{position:relative;min-width:0;padding:22px;border:1px solid var(--glf-line);border-radius:17px;background:#fff;box-shadow:0 4px 14px #183d2907;transition:transform .2s ease,border-color .2s ease,box-shadow .2s ease}
.glf-card:hover{transform:translateY(-3px);border-color:#c5dfce;box-shadow:0 14px 30px #183d2910}
.glf-icon{width:42px;height:42px;display:grid;place-items:center;margin-bottom:17px;border:1px solid #dcefe2;border-radius:13px;background:linear-gradient(145deg,#effaf2,#e2f4e8);color:#08794c;font-size:20px}
.glf-card h3,.glf-step h3{color:#1b3a29;font-size:16px;line-height:1.35;margin:0 0 8px;letter-spacing:-.2px}
.glf-card p,.glf-step p{color:#65776c;font-size:13px;line-height:1.75;margin:0}
.glf-workflow{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:24px}
.glf-step{position:relative;padding:23px;border:1px solid #e1ebe4;border-radius:17px;background:linear-gradient(145deg,#fff,#f8fbf9)}
.glf-step-num{display:flex;align-items:center;justify-content:space-between;margin-bottom:20px}
.glf-step-num span:first-child{color:#08794c;font-size:10px;font-weight:900;letter-spacing:1px}
.glf-step-num span:last-child{width:34px;height:34px;display:grid;place-items:center;border-radius:11px;background:#e8f6ec;color:#08794c;font-size:14px;font-weight:850}
.glf-cols{display:grid;grid-template-columns:1fr 1fr;gap:clamp(24px,5vw,62px);align-items:center}
.glf-checks{display:grid;gap:13px;margin:22px 0 0;padding:0;list-style:none}
.glf-checks li{display:flex;align-items:flex-start;gap:11px;color:#536a5c;font-size:13px;line-height:1.7}
.glf-checks li:before{content:"✓";width:21px;height:21px;display:grid;place-items:center;flex:none;border-radius:7px;background:#e6f6eb;color:#08794c;font-size:11px;font-weight:900}
.glf-evidence-panel{padding:22px;border:1px solid #e1ebe4;border-radius:20px;background:linear-gradient(145deg,#f8fbf9,#eef6f0);box-shadow:0 16px 36px #163e2909}
.glf-evidence-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:15px;color:#234b35;font-size:13px;font-weight:850}
.glf-evidence-top span{color:#809086;font-size:10px;font-weight:650}
.glf-record{padding:15px;border:1px solid #e5eee8;border-radius:13px;background:#fff}
.glf-record-title{display:flex;align-items:center;gap:10px;margin-bottom:13px}
.glf-record-logo{width:35px;height:35px;display:grid;place-items:center;border-radius:11px;background:#eaf6ee;color:#08794c;font-weight:900}
.glf-record-title strong{display:block;color:#244a34;font-size:12px}
.glf-record-title small{display:block;margin-top:3px;color:#87948c;font-size:9px}
.glf-record-line{display:flex;justify-content:space-between;gap:15px;padding:9px 0;border-top:1px solid #eff3f0;color:#68796f;font-size:10px}
.glf-record-line b{color:#365744;font-weight:750;text-align:right}
.glf-band{display:flex;align-items:center;justify-content:space-between;gap:24px;margin:36px 0 18px;padding:clamp(24px,4vw,40px);border-radius:22px;background:radial-gradient(circle at 90% 0,#16865d 0,transparent 35%),linear-gradient(120deg,#082f20,#08794c);color:#fff}
.glf-band h2{max-width:600px;color:#fff;margin:0 0 9px;font-size:clamp(24px,3vw,34px)}
.glf-band p{max-width:620px;color:#d7eee1;font-size:14px;line-height:1.7;margin:0}
.glf-band .glf-cta{flex:none;background:#fff;color:#075b3c!important;box-shadow:none}
.glf-page a:focus-visible,.glf-page summary:focus-visible{outline:3px solid #84d8a7;outline-offset:3px}
@media(max-width:900px){.glf-hero{grid-template-columns:1fr;min-height:0}.glf-hero-copy{max-width:760px}.glf-product{max-width:650px;width:100%;margin:0 auto;transform:none}.glf-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.glf-band{align-items:flex-start;flex-direction:column}}
@media(max-width:620px){.glf-hero{padding:26px 20px;border-radius:20px;margin-top:16px;gap:28px}.glf-hero h1{font-size:40px;letter-spacing:-1.8px}.glf-hero-copy>p{font-size:15px}.glf-hero-actions{display:grid;grid-template-columns:1fr}.glf-cta,.glf-cta-secondary{width:100%}.glf-product{padding:9px;border-radius:17px}.glf-product-window{padding:12px}.glf-metric{padding:9px 7px}.glf-metric strong{font-size:17px}.glf-table-preview-head,.glf-table-preview-row{grid-template-columns:1.25fr .75fr .75fr;padding:9px 8px;font-size:8px}.glf-grid,.glf-workflow,.glf-cols{grid-template-columns:1fr}.glf-section{padding:25px 0}.glf-band{padding:25px 20px;border-radius:18px}}
@media(prefers-reduced-motion:reduce){.glf-card,.glf-cta{transition:none}.glf-card:hover,.glf-cta:hover{transform:none}}

/* High-impact conversion hero */
.glf-hero-bold{grid-template-columns:minmax(0,1.02fr) minmax(460px,.98fr);min-height:610px;padding:clamp(34px,5vw,76px);border:0;border-radius:30px;background:radial-gradient(ellipse at 78% 45%,#176b49 0,transparent 42%),linear-gradient(120deg,#071f16 0%,#0a3826 55%,#0b4930 100%);box-shadow:0 28px 70px #0b38231c}
.glf-hero-bold:before{width:620px;height:620px;right:-190px;bottom:-420px;border-color:#ffffff20;box-shadow:0 0 0 48px #ffffff08,0 0 0 100px #ffffff06}
.glf-hero-bold .glf-hero-copy{position:relative;z-index:2;max-width:760px}
.glf-hero-bold .glf-eyebrow{color:#a9f36b;letter-spacing:1.8px}
.glf-eyebrow-pulse{width:8px;height:8px;border-radius:50%;background:#b9f66b;box-shadow:0 0 0 5px #b9f66b20}
.glf-hero-bold h1{max-width:760px;color:#fff;font-size:clamp(44px,5.6vw,76px);line-height:.99;letter-spacing:-3.8px;margin:24px 0 22px}
.glf-hero-bold h1 span{color:#baf56d}
.glf-hero-bold .glf-hero-copy>p{max-width:620px;color:#d0e5d8;font-size:clamp(16px,1.35vw,19px);line-height:1.75}
.glf-hero-bold .glf-hero-actions{gap:14px;margin-top:34px}
.glf-hero-bold .glf-cta-primary{min-height:64px;padding:0 13px 0 25px;border:1px solid #d5ff9b;border-radius:15px;background:#c5ff73;color:#102718!important;font-size:16px;box-shadow:0 12px 32px #a8ed5a35,0 0 0 6px #c5ff7315}
.glf-hero-bold .glf-cta-primary:hover{background:#d5ff98;transform:translateY(-3px);box-shadow:0 18px 38px #a8ed5a48,0 0 0 7px #c5ff731b}
.glf-cta-arrow{display:grid;place-items:center;width:38px;height:38px;margin-left:9px;border-radius:11px;background:#173b25;color:#d4ff9b;font-size:20px}
.glf-hero-bold .glf-cta-secondary-dark{min-height:60px;padding:0 20px;border:1px solid #ffffff38;border-radius:14px;background:#ffffff0b;color:#f1fff5!important}
.glf-hero-bold .glf-cta-secondary-dark:hover{background:#ffffff17;border-color:#ffffff75}
.glf-hero-proof{display:flex;flex-wrap:wrap;gap:10px 22px;margin-top:30px;color:#c3d9cb;font-size:12px;font-weight:650}
.glf-hero-proof span{display:inline-flex;align-items:center;gap:7px}
.glf-hero-proof b{color:#baf56d;font-size:14px}
.glf-visual-wrap{position:relative;isolation:isolate;min-width:0;padding:30px 8px}
.glf-visual-orbit{position:absolute;z-index:-1;border:1px solid #baf56d26;border-radius:50%;pointer-events:none}
.glf-orbit-one{width:520px;height:520px;max-width:100%;top:50%;left:50%;transform:translate(-50%,-50%);box-shadow:0 0 0 36px #baf56d08,0 0 0 78px #baf56d05}
.glf-orbit-two{width:390px;height:390px;top:50%;left:50%;transform:translate(-50%,-50%);border-style:dashed;border-color:#baf56d32}
.glf-visual-wrap .glf-product{z-index:1;width:100%;transform:rotateY(-4deg) rotateX(2deg);box-shadow:0 32px 90px #00000055,0 0 0 1px #ffffff18}
.glf-floating-label{position:absolute;z-index:3;display:flex;align-items:center;gap:9px;padding:11px 15px;border:1px solid #ffffff2c;border-radius:12px;background:#123d2b;color:#eaffef;box-shadow:0 12px 30px #00170e55;font-size:10px;font-weight:850;letter-spacing:.7px}
.glf-floating-top{top:0;right:-4px}.glf-floating-top span{color:#c5ff73;font-size:16px}
.glf-floating-bottom{bottom:0;left:-10px;color:#e5f7e9;letter-spacing:0;text-transform:none;font-size:11px}
.glf-floating-check{display:grid;place-items:center;width:20px;height:20px;border-radius:7px;background:#c5ff73;color:#173b25;font-size:12px}
@media(max-width:900px){.glf-hero-bold{grid-template-columns:1fr;gap:25px;min-height:0}.glf-hero-bold .glf-hero-copy{max-width:780px}.glf-visual-wrap{width:min(100%,700px);margin:0 auto}.glf-floating-top{right:0}.glf-floating-bottom{left:0}}
@media(max-width:620px){.glf-hero-bold{padding:30px 22px;margin-top:16px;border-radius:22px;gap:25px}.glf-hero-bold h1{font-size:clamp(42px,12vw,56px);letter-spacing:-2.8px}.glf-hero-bold .glf-hero-actions{display:grid;grid-template-columns:1fr}.glf-hero-bold .glf-cta-primary,.glf-hero-bold .glf-cta-secondary-dark{width:100%}.glf-hero-proof{display:grid;gap:9px;margin-top:23px}.glf-visual-wrap{padding:25px 0}.glf-visual-wrap .glf-product{transform:none}.glf-floating-label{font-size:8px;padding:8px 10px}.glf-floating-bottom{bottom:0}.glf-floating-top{top:0}}
@media(prefers-reduced-motion:reduce){.glf-hero-bold .glf-cta-primary{transition:none}}
</style>
<div class="glf-page">
<header class="glf-brandbar"><a class="glf-brand" href="/global-lead-finder"><span class="glf-brand-mark">C</span><span>Columbus Leads<small>by FlowBot</small></span></a><nav aria-label="Columbus Leads"><a href="#how-it-works">How it works</a><a href="#features">Features</a><a href="#decision-makers">Decision-makers</a><a href="#pricing">Pricing</a><a href="#faq">FAQ</a><a class="glf-nav-cta" href="/app#lead-finder">Find B2B leads <span aria-hidden="true">↗</span></a></nav></header>
<section class="glf-hero glf-hero-bold">
  <div class="glf-hero-copy">
    <div class="glf-eyebrow"><span class="glf-eyebrow-pulse"></span> GLOBAL B2B LEAD RESEARCH</div>
    <h1>Find B2B leads.<br><span>Discover your next customers.</span></h1>
    <p>Find and research potential business customers across countries — and the decision-makers who run them. Define your ideal customer, explore relevant companies and review the public sources behind each prospect.</p>
    <p class="glf-tagline">Discover Where Others Can’t Even Imagine.</p>
    <div class="glf-hero-actions">
      <a class="glf-cta glf-cta-primary" href="/app#lead-finder">Start finding leads <span class="glf-cta-arrow" aria-hidden="true">↗</span></a>
      <a class="glf-cta-secondary glf-cta-secondary-dark" href="#how-it-works">Explore how it works <span aria-hidden="true">↓</span></a>
    </div>
    <div class="glf-hero-proof"><span><b>✓</b> Named decision-makers</span><span><b>✓</b> ICP-guided research</span><span><b>✓</b> Source-linked records</span><span><b>✓</b> Excel export</span></div>
  </div>
  <div class="glf-visual-wrap">
    <div class="glf-visual-orbit glf-orbit-one"></div><div class="glf-visual-orbit glf-orbit-two"></div>
    <div class="glf-floating-label glf-floating-top"><span>✦</span> YOUR NEXT MARKET, MAPPED</div>
    <div class="glf-product" aria-label="Illustrative preview of the Columbus Leads dashboard">
      <div class="glf-product-top"><div class="glf-product-brand"><span class="glf-product-mark">C</span> Columbus Leads <span style="color:#9aa89f;font-weight:600">/ by FlowBot</span></div><span class="glf-product-state">Campaign workspace</span></div>
      <div class="glf-product-window">
        <div class="glf-product-heading"><div><small>Campaign overview</small><strong>Industrial automation buyers</strong><em>India · United States · United Kingdom</em></div><span class="glf-source-tag">SOP guided</span></div>
        <div class="glf-progress"><span></span></div>
        <div class="glf-metrics">
          <div class="glf-metric"><small>Saved leads</small><strong>128</strong></div>
          <div class="glf-metric"><small>Countries</small><strong>03</strong></div>
          <div class="glf-metric"><small>With website</small><strong>86%</strong></div>
        </div>
        <div class="glf-table-preview">
          <div class="glf-table-preview-head"><span>Business</span><span>Market</span><span>Evidence</span></div>
          <div class="glf-table-preview-row"><span class="glf-company"><i class="glf-company-icon">N</i>Northstar Mfg.</span><span>India</span><span class="glf-source-tag">Website</span></div>
          <div class="glf-table-preview-row"><span class="glf-company"><i class="glf-company-icon">A</i>Atlas Systems</span><span>United States</span><span class="glf-source-tag">Source</span></div>
          <div class="glf-table-preview-row"><span class="glf-company"><i class="glf-company-icon">V</i>Vertex Controls</span><span>United Kingdom</span><span class="glf-source-tag">Public page</span></div>
        </div>
        <div class="glf-product-foot"><span>Illustrative product preview</span><span>Source-linked research ↗</span></div>
      </div>
    </div>
    <div class="glf-floating-label glf-floating-bottom"><span class="glf-floating-check">✓</span> Every lead has context to review</div>
  </div>
</section>

<section class="glf-section" id="features">
  <div class="glf-section-head"><div class="glf-kicker">Built for focused prospecting</div><h2>A lead finder shaped around your ideal customer</h2><p class="glf-intro">Good B2B lead generation starts with a clear target. Columbus Leads brings your market brief, research workflow and saved prospects into one campaign-led experience.</p></div>
  <div class="glf-grid">
    <article class="glf-card"><div class="glf-icon">◎</div><h3>Research across countries</h3><p>Choose one or more markets and describe the regions, industries, company types and business models you want to explore.</p></article>
    <article class="glf-card"><div class="glf-icon">⌕</div><h3>ICP and SOP-led discovery</h3><p>Guide research with your ideal customer profile, qualification rules, buying signals and explicit exclusions.</p></article>
    <article class="glf-card"><div class="glf-icon">↗</div><h3>Public-source context</h3><p>Review discovered business details alongside available website, public contact information, source links and evidence.</p></article>
    <article class="glf-card"><div class="glf-icon">◷</div><h3>Campaign controls</h3><p>Prepare, start, pause, resume or stop a campaign. Saved leads remain available when you stop research.</p></article>
    <article class="glf-card"><div class="glf-icon">▤</div><h3>Excel-ready lead lists</h3><p>Export up to 5,000 saved campaign leads with available business details, public contacts, evidence and source links.</p></article>
    <article class="glf-card"><div class="glf-icon">✦</div><h3>Build a repeatable SOP</h3><p>Use the ChatGPT prompt builder to turn your product, audience and market requirements into a practical research brief.</p></article>
  </div>
</section>

<section class="glf-section" id="decision-makers">
  <div class="glf-section-head"><div class="glf-kicker">Beyond a business listing</div><h2>Find the actual decision-maker — not just a company name</h2><p class="glf-intro">Most lead tools stop at a business name, a generic email and a phone number. Columbus Leads goes further: it researches the person who actually runs the business — the owner, founder, director or manager — and cross-checks that name against official public company registries before showing it to you.</p></div>
  <div class="glf-grid">
    <article class="glf-card"><div class="glf-icon">☖</div><h3>Named decision-makers</h3><p>Discovers the CEO, founder, owner, director, managing partner or operations manager behind a business — not just a generic contact form.</p></article>
    <article class="glf-card"><div class="glf-icon">⚖</div><h3>Cross-checked against official registries</h3><p>Names are checked against free public company registries, such as UK Companies House, wherever the business is registered there — alongside public web research.</p></article>
    <article class="glf-card"><div class="glf-icon">◉</div><h3>Confidence you can see</h3><p>Every decision-maker is labelled Verified, Likely or Unconfirmed based on how many independent public sources agree — never a single unchecked guess.</p></article>
  </div>
  <p class="glf-intro" style="margin-top:18px"><strong>No guessed contacts, ever:</strong> a personal email is only shown when it was already published on the business's own website — Columbus Leads never invents an address.</p>
</section>

<section class="glf-section" id="how-it-works">
  <div class="glf-section-head"><div class="glf-kicker">A clear three-step workflow</div><h2>From customer profile to a reviewable prospect list</h2><p class="glf-intro">Keep the process simple: tell Columbus Leads what a good-fit company looks like, run the research campaign, then review the evidence before taking the next step.</p></div>
  <div class="glf-workflow">
    <article class="glf-step"><div class="glf-step-num"><span>STEP 01 · DEFINE</span><span>01</span></div><h3>Set your target market</h3><p>Choose countries and describe industries, company size, buyer profile, relevant signals and businesses you want to exclude.</p></article>
    <article class="glf-step"><div class="glf-step-num"><span>STEP 02 · DISCOVER</span><span>02</span></div><h3>Prepare and run research</h3><p>Create a campaign from your brief, prepare its research plan and monitor progress from your workspace.</p></article>
    <article class="glf-step"><div class="glf-step-num"><span>STEP 03 · REVIEW</span><span>03</span></div><h3>Validate and export</h3><p>Inspect saved business records, open source links, review evidence and download supported campaign results to Excel.</p></article>
  </div>
</section>

<section class="glf-section glf-cols">
  <div><div class="glf-kicker">Evidence over guesswork</div><h2>Know why a business made the list</h2><p class="glf-intro">A company name by itself is not enough. Source context helps your team review whether a prospect fits your ICP and decide which records need more validation.</p>
    <ul class="glf-checks">
      <li><span><strong>Business identity:</strong> company name and target country where identified.</span></li>
      <li><span><strong>Public business details:</strong> website, public email or phone when present in available sources.</span></li>
      <li><span><strong>Traceable research:</strong> source name, source URL and supporting evidence for review.</span></li>
      <li><span><strong>Organized output:</strong> saved campaign records, lead scores and Excel export.</span></li>
    </ul>
  </div>
  <div class="glf-evidence-panel">
    <div class="glf-evidence-top">Inside a research record <span>Illustrative example</span></div>
    <div class="glf-record">
      <div class="glf-record-title"><span class="glf-record-logo">N</span><div><strong>Northstar Manufacturing</strong><small>Industrial equipment · India</small></div></div>
      <div class="glf-record-line"><span>Official website</span><b>northstar.example ↗</b></div>
      <div class="glf-record-line"><span>Public contact</span><b>When available</b></div>
      <div class="glf-record-line"><span>Research source</span><b>Company website</b></div>
      <div class="glf-record-line"><span>Evidence status</span><b style="color:#08794c">Ready for review ✓</b></div>
    </div>
  </div>
</section>

<section class="glf-section">
  <div class="glf-section-head"><div class="glf-kicker">Flexible business research</div><h2>Built for the markets and customers you serve</h2><p class="glf-intro">Use a global B2B lead finder for focused company discovery, sales prospecting and business lead research—not a generic list that ignores your target customer.</p></div>
  <div class="glf-grid">
    <article class="glf-card"><h3>B2B sales teams</h3><p>Research target accounts and organize prospects before sales outreach.</p></article>
    <article class="glf-card"><h3>Startups and founders</h3><p>Explore potential customer segments and new markets for your offer.</p></article>
    <article class="glf-card"><h3>Agencies and consultants</h3><p>Build focused business prospect lists around a service niche and ideal client.</p></article>
  </div>
</section>

<section class="glf-section" id="pricing">
  <div class="glf-section-head"><div class="glf-kicker">No seat, no subscription</div><h2>Pay once for leads, not a monthly seat</h2><p class="glf-intro">Most lead-gen tools charge a recurring per-seat fee before you see a single lead. Columbus Leads uses prepaid, one-time credits — buy leads only when you need them.</p></div>
  <div class="glf-grid">
    <article class="glf-card"><div class="glf-icon">₹</div><h3>Columbus Leads</h3><p>$1.10 (₹100) for 200 leads, or $5.40 (₹500) for 1,200 leads. One-time purchase, no subscription, no per-seat fee.</p></article>
    <article class="glf-card"><h3>Typical SMB tools</h3><p>Budget competitors like Apollo.io or Lusha start around $29–$49 per seat, per month — a recurring charge regardless of how many leads you actually use that month.</p></article>
    <article class="glf-card"><h3>Enterprise platforms</h3><p>Database-first platforms like ZoomInfo typically start at $15,000+ per year, built for large sales teams rather than a founder or small agency.</p></article>
  </div>
  <p class="glf-intro" style="margin-top:18px">Prices above are independently published rates as of research at time of writing; verify current competitor pricing directly with each vendor before comparing.</p>
</section>

<div class="glf-band"><div><h2>Make your next prospecting campaign more focused.</h2><p>Define your ideal customer, choose your markets and start a source-aware B2B lead research campaign with Columbus Leads.</p><small style="display:block;margin-top:10px;color:#c8e6d4">A lead research product by FlowBot.</small></div><a class="glf-cta" href="/app#lead-finder">Start finding B2B leads <span aria-hidden="true">→</span></a></div>
</div>`,

};

const AI_EMPLOYEE = {
  path: "/ai-employee",
  crumb: "AI Employee",
  priority: "0.9",
  changefreq: "monthly",
  lastmod: "2026-12-22",
  title: "AI Employee for WhatsApp That Updates Your Records | FlowBot",
  desc: "Answers WhatsApp messages from your own instructions and PDFs, writes rows to your Google Sheet, asks when a detail is missing, and hands the hard ones to a person.",
  h1: "An AI employee that works your records, not just the chat",
  body: `
<article class="doc">
<h1>An AI employee that works your records, not just the chat</h1>
<p class="lead">Most "AI chatbots" answer questions and stop there. An <strong>AI Employee</strong> in <a href="/">FlowBot</a> does the part that actually costs you time: it reads the message, works out what is missing, asks for that one thing, and then writes the result into your own Google Sheet — the same sheet your staff already use. It runs on your WhatsApp number and inside your flow, so you decide where it starts and where it hands over to a person.</p>

<h2>What makes it an employee rather than a chatbot</h2>
<ul>
  <li><strong>It acts on the register.</strong> Append a row, update the row that already exists, look something up, sort a watch list. Not a reply about your data — a change to it.</li>
  <li><strong>It asks instead of guessing.</strong> If a delivery arrives without an expiry date, it asks for the expiry date and nothing else, then writes the complete record.</li>
  <li><strong>It knows an identity from a duplicate.</strong> Tell it a batch, order or invoice number it already holds and it updates that row rather than opening a second one.</li>
  <li><strong>It remembers the customer.</strong> Names, preferences and anything you told it to capture carry across conversations.</li>
  <li><strong>It knows when to stop.</strong> Anything you mark as a human decision goes to the number you set, with the conversation attached.</li>
</ul>

<h2>It works from your business, not from the internet</h2>
<p>You write the employee's brief in plain language — what the business is, what the sheet is for, what it may answer, what it must refuse. Upload a PDF and FlowBot indexes it once; only the relevant passages are sent to the model when a customer asks something it covers. A pharmacy's standard operating procedure, a hotel's house rules, a dealership's warranty terms: the employee answers from that document, not from whatever a general model happens to believe.</p>
<p>Two rules are enforced rather than requested. It never fills a customer-specific value in by itself — a drug, a batch, a quantity, a price — and a turn that only read your sheet is not allowed to claim it wrote to it.</p>

<h2>Your records stay in your own spreadsheet</h2>
<p>Connect Google once and the employee works your sheet directly: read a tab, append a row using the real column headers, update the rows that match an identifying column, find records, clear or sort a range. Date questions are not left to the model — "what expires in the next 30 days" is compared in code against the dates in the sheet, and the employee reports what comes back rather than counting days itself.</p>
<p>Every change it makes is reported to the owner's WhatsApp number in one line: who changed what, and when.</p>

<h2>A worked example: a pharmacy stock desk</h2>
<p>This is a real template in the builder, with sample data you can copy. Staff message the number the way they would speak:</p>
<ol class="steps">
  <li><strong>"60 strips of Azithromycin 500mg came in from Kayaa Healthcare, batch B-1244."</strong> The employee repeats it back and asks for the one thing missing — the expiry date.</li>
  <li><strong>"9 August 2027."</strong> A bare date, with the rest of the record three messages up. It assembles the whole thing and writes the row: drug, strength, form, batch, quantity, expiry, supplier, who updated it and when.</li>
  <li><strong>"40 more Amoxicillin 500mg, same batch B-1142."</strong> That batch is already in the register, so the quantity goes from 250 to 290 on the existing row. No second row, no lost history.</li>
  <li><strong>"What is expiring in the next 30 days?"</strong> The dates are compared in code: what has already expired first, then what is due, soonest first, with the days left on each.</li>
</ol>
<p>Dates are read the way people say them and written as a sortable date, so the ninth of August never becomes the eighth of September.</p>

<h2>Five employees, one block each</h2>
<ul>
  <li><strong>AI Employee</strong> — answers from your instructions and indexed PDF, remembers customers, works the connected sheet.</li>
  <li><strong>AI Employee Pro</strong> — adds the owner-in-the-loop Learning Center, daily owner updates, reading of PDFs customers send in, and photo reading.</li>
  <li><strong>AI Sales Employee</strong> — qualifies buyers, recommends the products you configured, runs the sales conversation.</li>
  <li><strong>AI Scheduling Employee</strong> — owns a real calendar and clock: checks availability, books, reschedules, cancels and reminds before the slot.</li>
  <li><strong>Sarvam AI Employee</strong> — the same employee on the Sarvam provider, for Indian-language conversations.</li>
</ul>

<h2>Where an AI Employee is the wrong tool</h2>
<p>If your questions have fixed answers, a menu is cheaper, faster and cannot be talked out of anything — build that with ordinary <a href="/chatbot-flow-builder">flow blocks</a> and keep the AI for the open-ended part. An AI Employee also will not replace a multi-agent team inbox with assignment rules, or a campaign manager. And it needs two connections of yours: a WhatsApp provider for the number, and an AI provider for the model. Both stay in your account.</p>
<p>Start with the pharmacy template to see the whole thing working, then point it at your own sheet: <a href="/app">open the free builder</a>, or read <a href="/how-to-make-a-whatsapp-bot">how to make a WhatsApp bot</a> first.</p>
</article>`,
  faqs: [
    {
      q: "What is an AI Employee?",
      a: "A block in your WhatsApp flow that answers from your own written instructions and uploaded PDF, remembers the customer, and acts on your connected Google Sheet — appending, updating and looking up records — instead of only replying. You decide where it starts in the conversation and which situations it must hand to a person.",
    },
    {
      q: "Can it write to my Google Sheet, or only read it?",
      a: "Both. After you connect Google, it can read a tab, append a row using your real column headers, update the rows matching an identifying column such as a batch or order number, find records, and sort or clear a range. Every change is reported to the owner's WhatsApp number with who made it and when.",
    },
    {
      q: "Will it invent details when it does not know something?",
      a: "It is built not to. Customer-specific values must come from the conversation or from rows already in your sheet, and when a required detail is missing it asks for that one detail rather than filling it in. A turn that only read your sheet is also not allowed to tell the customer it wrote something.",
    },
    {
      q: "Do I need my own API key?",
      a: "You need a WhatsApp provider for the number — Meta Cloud API, Twilio, Green API or Whapi.cloud — and an AI provider configured for the employee. Both are your own accounts, so the conversation data and the bill stay with you.",
    },
    {
      q: "What happens when it cannot answer?",
      a: "It hands over to the WhatsApp number you set on the block, with the conversation behind it, and says so plainly to the customer. Anything you define as a human decision — medical or dosage questions, refunds, exceptions — can be routed that way on purpose.",
    },
  ],
};

const META_SETUP = {
  path: "/meta-whatsapp-cloud-api-setup",
  crumb: "WhatsApp Cloud API setup",
  priority: "0.9",
  changefreq: "monthly",
  lastmod: "2026-12-22",
  title: "WhatsApp Cloud API Setup: Token, Number ID and Webhook",
  desc: "Create the Meta app, copy the phone number ID, generate a system-user token with the five permissions it needs, paste both into FlowBot, and point Meta's webhook at your bot.",
  h1: "Connect Meta's WhatsApp Cloud API, step by step",
  body: `
<article class="doc">
<h1>Connect Meta's WhatsApp Cloud API, step by step</h1>
<p class="lead">Meta's Cloud API is the official way to put a bot on a WhatsApp number, and it is free to start: the test number needs no credit card. This covers the whole path — registering as a developer, creating the app, getting a token that does not expire, wiring the webhook, and publishing the app so messages actually reach real people. Budget half an hour the first time.</p>

<h2>Step 1 — Register as a Meta developer</h2>
<p>There is no separate developer login. You register your existing Facebook account as a developer account, once:</p>
<ol class="steps">
  <li>Log in to Facebook in the same browser, then open <strong>developers.facebook.com</strong> and click <strong>Get started</strong> (top right). The registration flow itself lives at <code>developers.facebook.com/async/registration</code> if the button hides from you.</li>
  <li>Accept the <strong>Platform Terms</strong> and <strong>Developer Policies</strong>.</li>
  <li>Confirm your <strong>phone number</strong> with the SMS code Meta sends, then confirm your <strong>email address</strong>.</li>
  <li>Pick an occupation when asked. It changes nothing about what you can build.</li>
</ol>
<p>Two things worth knowing now: the Facebook account you use becomes the owner of everything that follows, so use the one that should own the business long-term — moving an app between accounts later is painful. And Meta may ask you to enable two-factor authentication before you can create a system user in step 4; doing it now saves an interruption.</p>

<h2>Step 2 — Create the app</h2>
<ol class="steps">
  <li>Go to <strong>My Apps</strong> (<code>developers.facebook.com/apps</code>) and click <strong>Create app</strong>.</li>
  <li>Give it a name. This is internal, but keep it close to your business name — it shows up in Business settings next to your other assets.</li>
  <li>When Meta asks what the app is for, choose <strong>"Connect with customers through WhatsApp"</strong>. That adds the WhatsApp product for you; picking "Other" means adding it manually later.</li>
  <li>Enter the contact email and select your <strong>Business portfolio</strong>. If you have none, Meta offers to create one — do that, because the system user in step 4 lives inside a portfolio.</li>
  <li>Re-enter your Facebook password to confirm.</li>
</ol>
<p>You land on the App Dashboard. Everything in this guide is reachable from the left menu:</p>
<figure class="shot">
  <img src="/meta-step-dashboard.jpg" alt="Meta app dashboard with a left menu listing Dashboard, Required actions, Use cases, Testing, Publish, App settings and App roles, and a Use cases card for Connect with customers through WhatsApp." loading="lazy" width="1470" height="700">
  <figcaption>The left menu is the whole map. <strong>Use cases</strong> holds the WhatsApp screens; <strong>Publish</strong> is step 7; <strong>App settings → Basic</strong> is where the privacy policy URL goes.</figcaption>
</figure>

<h2>Step 3 — Find API Setup, and copy the Phone Number ID</h2>
<p>Click <strong>Use cases</strong> in the left menu, then <strong>Customise</strong> on the WhatsApp use case. A second menu appears, and the only two entries you need are in it:</p>
<figure class="shot">
  <img src="/meta-step-menu.jpg" alt="The Customise use case screen for Connect on WhatsApp, with a menu listing Permissions and features, Quickstart, API Setup, Configuration and more." loading="lazy" width="900" height="700">
  <figcaption><strong>API Setup</strong> gives you the number and its ID. <strong>Configuration</strong> is where the webhook goes in step 6.</figcaption>
</figure>
<p>Open <strong>API Setup</strong>. It shows a free test number, and underneath it two long numbers: a <strong>Phone number ID</strong> and a <strong>WhatsApp Business Account ID</strong>. FlowBot needs the <strong>Phone number ID</strong> — the 15-digit value, not the +1 555 number printed above it. Copying the wrong one is the commonest reason activation fails with an unhelpful error.</p>
<p>The same screen offers a <strong>temporary access token</strong>. It works, and it dies 24 hours later. Use it only to see a message go through in the next ten minutes; for anything you leave running, do step 4.</p>

<h2>Step 4 — Generate a permanent token</h2>
<p>A permanent token comes from a <strong>system user</strong>, not from the API Setup screen. Open <strong>business.facebook.com/settings</strong> (or the gear icon in your Business portfolio) and go to <strong>Users → System users</strong>.</p>
<ol class="steps">
  <li><strong>Add</strong> a system user, name it something like "FlowBot", and give it <strong>Admin</strong> access.</li>
  <li>Open it and click <strong>Add assets</strong>. Add your <strong>app</strong> and your <strong>WhatsApp account</strong>, both with full control. A system user that owns neither will produce a token that authenticates and then fails on every send — this step is skipped more often than any other.</li>
  <li>Click <strong>Generate token</strong>, pick your app, and set the expiry to <strong>Never</strong>.</li>
  <li>Select these five permissions:</li>
</ol>
<figure class="shot">
  <img src="/meta-step-permissions.jpg" alt="Meta Business settings, Generate token dialog, with five permissions selected: business_management, manage_app_solution, whatsapp_business_manage_events, whatsapp_business_management and whatsapp_business_messaging." loading="lazy" width="1470" height="746">
  <figcaption>Miss <code>whatsapp_business_messaging</code> and the bot can read but never reply.</figcaption>
</figure>
<p>Copy the token when it appears. Meta shows it once — there is no second viewing, only a new token.</p>

<h2>Step 5 — Put the token into FlowBot</h2>
<p>In the builder, open <strong>3 · Connect to WhatsApp and test</strong>, choose <strong>Meta Cloud API</strong>, and paste the token into <strong>Access token</strong> and the 15-digit ID into <strong>Phone number ID</strong>. The token is stored on the backend and never sent back to the browser.</p>
<figure class="shot">
  <img src="/meta-step-connect.jpg" alt="FlowBot's Connect a provider panel with Meta Cloud API selected and fields for Access token and Phone number ID above an Activate bot button." loading="lazy" width="620" height="400">
  <figcaption>Two fields and a button. Everything else about the connection is derived from them.</figcaption>
</figure>
<p>Press <strong>Activate bot</strong>. If you later swap the temporary token for a permanent one, paste the new token here and activate again — nothing else changes, and the webhook stays valid.</p>

<h2>Step 6 — Point Meta's webhook at your bot</h2>
<p>Activation reveals a <strong>Callback URL</strong> and a <strong>Verify token</strong>, both specific to this bot.</p>
<figure class="shot">
  <img src="/meta-step-webhook.jpg" alt="FlowBot showing the bot is live, with a callback URL ending in the bot key and a verify token, each with a copy button." loading="lazy" width="718" height="232">
  <figcaption>Copy these two. They are what makes Meta trust your endpoint.</figcaption>
</figure>
<p>Back in Meta, open <strong>Use cases → Customise → Configuration</strong>, click <strong>Edit</strong> on the webhook, and paste both exactly. Meta immediately sends a verification request; FlowBot answers it and the dialog accepts. If it refuses, the token has a stray space or the bot was deactivated after you copied it.</p>
<p>What happens in that second is worth knowing, because it is what you debug against: Meta sends a GET to your Callback URL carrying <code>hub.mode=subscribe</code>, <code>hub.verify_token</code> and a random <code>hub.challenge</code>. FlowBot compares the verify token against the one it generated for this bot and, if they match, echoes the challenge back with a 200. A mismatch gets a 403 and Meta shows "The callback URL or verify token couldn't be validated" — which always means the token, the URL, or an inactive bot, never a Meta outage.</p>
<p>Then subscribe to the <strong>messages</strong> field. People forget this constantly: verification succeeding only means Meta can reach you. Without the <code>messages</code> subscription Meta never sends anything, the bot looks broken, and neither console says why.</p>

<h2>Step 7 — Publish the app</h2>
<p>A new app is in <strong>Development</strong> mode, and this is the trap that wastes afternoons: in development mode the API accepts your calls and returns success, but the message is never delivered to anyone who is not a developer, tester or admin on the app. Nothing reports an error.</p>
<p>To publish it:</p>
<ol class="steps">
  <li>Go to <strong>App settings → Basic</strong> and fill in the <strong>Privacy Policy URL</strong>. Meta will not let you go live without one, and it must resolve.</li>
  <li>Add the app <strong>category</strong> and an icon while you are there — both are checked.</li>
  <li>Open <strong>Publish</strong> in the left menu, or use the <strong>App Mode</strong> toggle at the top of the Dashboard, and switch from <strong>Development</strong> to <strong>Live</strong>.</li>
</ol>
<p>If you are only ever messaging yourself and your own testers, Development mode is fine and you can skip this. The moment a customer is meant to receive something, it has to be Live.</p>

<h2>Business verification — what it is actually for</h2>
<p>You do <em>not</em> need business verification to start. An unverified account can message up to <strong>250 unique customers in 24 hours</strong>, with a cap on templates and phone numbers. That is enough to run a real pilot.</p>
<p>Verification — submitting business documents in <strong>Business settings → Business info</strong> — raises those ceilings, and is also what a display name and the green tick eventually depend on. Do it when the 250 limit starts hurting, not before you have proven the flow.</p>

<h2>The 24-hour window, and why templates exist</h2>
<p>This catches everyone eventually. When a customer messages you, a <strong>24-hour service window</strong> opens and you may reply freely with anything the flow produces. Once it closes, free-form replies are rejected by Meta — not delivered late, rejected. To start a conversation, or to write after the window shuts, you must send an <strong>approved message template</strong>.</p>
<p>Templates are written and submitted in <strong>Business settings → WhatsApp manager → Message templates</strong>, in one of four categories — marketing, utility, authentication or service — and Meta reviews each one, usually within minutes but sometimes a day. A bot that answers incoming messages never needs one; a bot that nudges people about abandoned carts or appointment reminders needs one per message it might send.</p>

<h2>What it costs once real customers arrive</h2>
<p>Building the bot is free and so is the test number. Meta bills <strong>per delivered message</strong>, by category, and the rate depends on the recipient's country — a utility message to India is around $0.0014 and a marketing message in North America around $0.025, so the same bot can cost very different amounts depending on who it talks to.</p>
<p>Since 1 October, every business phone number also gets <strong>1,000 free service messages a month</strong> — service being your replies inside that 24-hour window. Past a thousand, replies bill at the utility rate for that country. For a bot that answers questions rather than broadcasts, that free allowance covers a surprising amount of traffic. FlowBot adds nothing on top of Meta's rates; you are billed by Meta, on your own account.</p>

<h2>Step 8 — Send one real message</h2>
<p>Message the number from your own phone. The first reply should be your welcome block. If it stays silent, work through these in order:</p>
<ul>
  <li><strong>Nothing arrives at all.</strong> The <code>messages</code> subscription is missing, or the Callback URL points at a bot you have since deactivated.</li>
  <li><strong>Messages arrive but nothing is sent back.</strong> The token is missing <code>whatsapp_business_messaging</code>, or the system user does not own the WhatsApp account.</li>
  <li><strong>The API says success but the customer gets nothing.</strong> The app is still in Development mode. Step 7.</li>
  <li><strong>It worked yesterday and not today.</strong> You used the temporary token. Step 4.</li>
  <li><strong>Only you can message it.</strong> A test number replies only to numbers on its allow-list, which you add on the API Setup screen.</li>
</ul>

<h2>Going from the test number to a real one</h2>
<p>The test number proves the flow; it cannot be your business identity. Using your own number means it must not be registered on the WhatsApp or WhatsApp Business app — delete that account first or pick a different number — and then you register it with a display name, which Meta reviews. Nothing about the bot changes: paste the new Phone number ID and activate again.</p>
<p>Meta's own documentation stays authoritative on the console itself, which they redesign regularly: <a href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started" target="_blank" rel="noopener noreferrer">Cloud API: Get started</a> and <a href="https://developers.facebook.com/docs/whatsapp/cloud-api/guides/set-up-webhooks" target="_blank" rel="noopener noreferrer">Set up webhooks</a>.</p>

<h2>If Cloud API is more than you want to deal with</h2>
<p>Cloud API is free and official, and it is also the most technical of the four connections FlowBot supports. <a href="/whatsapp-bot-comparisons">Green API, Whapi.cloud and Twilio</a> trade a monthly fee for skipping developer registration, system users, webhook verification and app publishing entirely — you paste one key and activate. The bot you built does not change either way; only this panel does.</p>
<p>Build the flow first and connect afterwards: <a href="/app">open the builder</a>, or read <a href="/how-to-make-a-whatsapp-bot">how to make a WhatsApp bot</a>.</p>
</article>`,
  faqs: [
    {
      q: "Is the WhatsApp Cloud API free?",
      a: "The API itself is free and the test number needs no credit card. On a real number Meta bills per delivered message, by category (marketing, utility, authentication, service) and by the recipient's country, and every number gets 1,000 free service messages a month — service being your replies inside the customer's 24-hour window. FlowBot adds nothing on top of Meta's rates; the bill is Meta's, on your own account.",
    },
    {
      q: "Why does my access token stop working after a day?",
      a: "The token on the API Setup screen is a temporary one and expires in 24 hours. A permanent token comes from a system user in Meta Business settings, with the expiry set to Never and five permissions granted: business_management, manage_app_solution, whatsapp_business_manage_events, whatsapp_business_management and whatsapp_business_messaging.",
    },
    {
      q: "Where do I find the Phone Number ID?",
      a: "Meta app → Use cases → Customise → API Setup. It is the long numeric ID printed under the phone number itself, not the +1 555 number. The WhatsApp Business Account ID sits next to it and is a different value; FlowBot asks only for the Phone number ID.",
    },
    {
      q: "Meta accepted my webhook but the bot never replies. Why?",
      a: "Verification only proves Meta can reach the URL. You also have to subscribe to the messages field on the Configuration screen — without it Meta never delivers anything. If messages do arrive and nothing goes back out, the token is missing whatsapp_business_messaging or the system user does not have the WhatsApp account assigned as an asset.",
    },
    {
      q: "Do I need a separate developer account?",
      a: "No. You register your existing Facebook account as a developer at developers.facebook.com: accept the Platform Terms and Developer Policies, confirm your phone number with an SMS code and your email, and pick an occupation. Use the account that should own the business long-term, because moving an app between accounts afterwards is painful.",
    },
    {
      q: "Does my app have to be published to send messages?",
      a: "To real customers, yes. In Development mode the API accepts the call and returns success, but the message is only delivered to people with a developer, tester or admin role on the app — a silent failure. Publishing needs a working Privacy Policy URL in App settings → Basic, then the App Mode toggle switched to Live. If you are only messaging your own testers, Development mode is fine.",
    },
    {
      q: "Do I need business verification before I can start?",
      a: "No. An unverified account can message up to 250 unique customers in 24 hours, with limits on templates and phone numbers. Verification raises those ceilings and is what a display name eventually depends on, so do it when the 250 limit starts hurting rather than before the flow is proven.",
    },
    {
      q: "Can I use a number that is already on WhatsApp?",
      a: "Not while it is registered to the WhatsApp or WhatsApp Business app. You have to delete that account from the app first, or use a different number. This is a Meta rule, not a FlowBot one.",
    },
  ],
};

const pages = [HOME, GUIDE, RESTAURANTS, HOTELS, ECOMMERCE, WHATSAPP_MINI_STORE, SHOPIFY_PAGE, TEMPLATES, EXPORT, ALTERNATIVES, FLOW_BUILDER, AI_EMPLOYEE, META_SETUP, FREELANCERS, DEVELOPERS, GLOBAL_LEAD_FINDER, ...GLOBAL_LEAD_SEO_PAGES.pages, ...GLOBAL_LEAD_ARTICLES.pages];
SEO_CONTENT_REFRESH.apply(pages);

/* ------------------------- sitemap + llms.txt ------------------------- */

// A lastmod is a claim about when the page last actually changed. Every URL in
// this sitemap carried one of two blanket dates -- the seventeen pages the
// December refresh rewrote, and the global LASTMOD on everything else, whether
// or not it had been touched. Google's guidance is that it ignores a lastmod it
// finds unreliable, and the January 2027 core update is specifically about
// freshness, so a date on every page is worth less than a date on the pages
// that earned one. Pages without a known change date now say nothing.
const sitemapEntry = (p) => [
  "  <url>",
  `    <loc>${CANONICAL}${p.path}</loc>`,
  ...(p.lastmod ? [`    <lastmod>${p.lastmod}</lastmod>`] : []),
  `    <changefreq>${p.changefreq}</changefreq>`,
  `    <priority>${p.priority}</priority>`,
  "  </url>",
].join("\n");

const sitemapXml = (extra = []) => {
  const urls = [
    ...pages.map(sitemapEntry),
    ...extra.map(sitemapEntry),
    `  <url>\n    <loc>${CANONICAL}/app</loc>\n    <lastmod>2026-12-04</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.9</priority>\n  </url>`,
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
};

const llmsTxt = (extraDocs = []) => `# FlowBot

> FlowBot (${CANONICAL}) is a free, visual drag-and-drop WhatsApp bot builder. Users design chatbot flows on a flowchart canvas with 40+ ready blocks, build custom blocks in the Block Lab, draft bots with an AI Builder chat, test in a live simulator, launch on Meta WhatsApp Cloud API, Twilio, Green API or Whapi.cloud, and can export the complete bot as a standalone Node.js + Express project (ZIP). Flows are deterministic by default; AI blocks are optional and use the user's own Anthropic/OpenAI/Gemini API key.

Key facts:
- Price: free (users pay only their WhatsApp provider's message costs)
- No signup needed to try (guest mode)
- Unique feature: full source-code export — no lock-in
- Bots also run as an embeddable website chat widget (one script tag) and get public share pages others can try live and clone
- Built-in per-bot analytics (conversations, messages, channels)
- Templates: restaurant, hotel (77 blocks), online store, bank, chess academy, gym

## Pages

${pages.map((p) => `- [${p.title}](${CANONICAL}${p.path || "/"}): ${p.desc}`).join("\n")}
- [FlowBot Studio — free WhatsApp chatbot builder](${CANONICAL}/app): Build no-code WhatsApp conversation flows with 40+ blocks, templates, a live simulator, provider integrations and Node.js code export.
${extraDocs.length ? `\n## Docs\n\n${extraDocs.map((d) => `- [${d.title}](${CANONICAL}${d.path}): ${d.desc}`).join("\n")}\n` : ""}`;

module.exports = { pages, renderPage, sitemapXml, llmsTxt, CANONICAL, LASTMOD, CSS, NAV, FOOTER, LOGO_SVG };
