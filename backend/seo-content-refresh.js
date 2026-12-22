// Targeted, original content and metadata refresh for FlowBot's existing SEO pages.
// External research is attributed and linked. No third-party article copy is reproduced.
const updates = {
  "/": {
    // Nine out of ten clicks this site gets are people searching its name, and
    // the name sat at the end of the title behind a generic phrase. At position
    // 2.5 for "flowbot" the page was taking 17.9% of those clicks, which is low
    // for a brand search -- the result did not announce itself. Brand first, and
    // then the one thing no managed platform in that SERP offers.
    title: "FlowBot — Free WhatsApp Chatbot Builder You Own",
    desc: "Build a WhatsApp chatbot free on a visual canvas, test the conversation live, launch it on your own Meta, Twilio, Green API or Whapi number, and export the Node.js code. No platform fee, no lock-in.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Why businesses are building around messaging</h2>
<p>Customers increasingly expect to discover products, ask questions and get support in the same conversation. Meta's 2026 State of Business Messaging research, commissioned from Kantar and based on 11,056 consumers across 22 markets, reports that 73.3% prefer messaging when communicating with a business. Meta's India update separately reports that 91% of online adults in India chat with businesses weekly. These are survey findings, not a promise that every business will see the same results.</p>
<p>FlowBot helps teams turn those conversations into a defined workflow: greet the customer, understand the request, collect the details needed to act, answer from approved business information and route exceptions to a person. You choose the provider connection and decide which steps should be automated.</p>
<p><a href="https://whatsappbusiness.com/resources/resource-library/state-of-business-messaging/" target="_blank" rel="noopener noreferrer">Read Meta's 2026 State of Business Messaging research</a> · <a href="https://about.fb.com/news/2025/09/bringing-new-tools-to-help-businesses-boost-engagement-customer-support-and-discoverability/" target="_blank" rel="noopener noreferrer">Meta's India business messaging update</a>.</p><h2>Bring an AI Employee into the workflow</h2><p>For questions that need more than a fixed menu, configure an <a href="/ai-employee">AI Employee</a> with your business instructions and approved knowledge. Define what it may answer, what details it should collect and when it must hand the conversation to a human. Review sample conversations before enabling it for customers; keep order, booking and payment confirmations tied to verified business systems.</p><p>Meta's own Business AI guidance also highlights business knowledge, customer questions and handoff controls as parts of an AI-assisted messaging experience. FlowBot's AI Employee is a separate configurable workflow, so confirm the features and provider requirements in the product before launch. <a href="https://whatsappbusiness.com/products/business-app-ai-agent/" target="_blank" rel="noopener noreferrer">Meta: Business Agent overview</a>.</p></section>`
  },
  "/how-to-make-a-whatsapp-bot": {
    title: "How to Build a WhatsApp Chatbot: Setup, Testing & Launch",
    desc: "A practical WhatsApp chatbot setup guide: map customer questions, build and test the flow, connect an eligible WhatsApp API provider and plan human handoff.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Plan the conversation before you connect WhatsApp</h2>
<p>Start with the top reasons customers contact you. Group them into intents such as product questions, order status, bookings, support and requests that need a person. For each intent, define the information the bot needs, the answer it is allowed to give and the point where it must stop and hand the conversation to your team.</p>
<h3>A launch checklist that prevents common failures</h3><ul>
<li>Write the first greeting and make the next action obvious.</li><li>Keep menu choices short and include a route for “something else”.</li><li>Test missing fields, unexpected replies, invalid phone numbers and repeat messages.</li><li>Check provider credentials, webhook delivery and the business number before launch.</li><li>Tell customers when a person will take over and make the handoff visible to staff.</li><li>Review real conversations after launch and update the flow when customers get stuck.</li></ul>
<p>Meta's business messaging education describes automation as one part of a wider customer journey, alongside product discovery, utility updates and customer service. Its guidance also emphasizes useful, relevant messages and clear expectations. <a href="https://www.facebook.com/business/learn/lessons/whatsapp-business-strategy-lesson" target="_blank" rel="noopener noreferrer">Read Meta Blueprint's WhatsApp Business messaging strategy</a>.</p></section>`
  },
  "/whatsapp-bot-for-restaurants": {
    title: "Restaurant WhatsApp Ordering Bot | Menu & Table Requests",
    desc: "Plan a restaurant WhatsApp bot for menu questions, takeaway orders, table requests and order updates, with staff handoff for changes and special cases.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Design the restaurant journey around an actual order</h2>
<p>A useful restaurant bot should do more than send a menu PDF. Help a customer choose dine-in, takeaway or delivery; show the relevant menu; capture item, quantity and permitted customizations; collect the required contact and fulfilment details; then repeat the order back for confirmation.</p>
<h3>Keep staff in control of exceptions</h3><ul><li>Route allergy questions to staff instead of guessing about ingredients or cross-contamination.</li><li>Escalate unavailable items, large catering orders and delivery-area exceptions.</li><li>Make opening hours, last-order times and holiday schedules easy to update.</li><li>Send an order summary and state clearly whether the order is requested, accepted or paid.</li></ul>
<p>Meta's business messaging research points to customer interest in messaging for commerce and service, but a bot still needs accurate menu, availability and fulfilment data. Do not confirm a table, payment or delivery unless the connected workflow has actually confirmed it. <a href="https://whatsappbusiness.com/resources/resource-library/state-of-business-messaging/" target="_blank" rel="noopener noreferrer">Source: Meta/Kantar, State of Business Messaging (2026)</a>.</p></section>`
  },
  "/whatsapp-bot-for-hotels": {
    title: "Hotel WhatsApp Chatbot | Guest Support & Concierge",
    desc: "Map a hotel WhatsApp concierge for pre-arrival questions, check-in information, guest requests and service routing, with front-desk handoff for exceptions.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Use WhatsApp across the guest journey</h2>
<p>Hotel messaging works best when it connects the stages around a stay: pre-arrival questions, directions and check-in instructions, requests during the visit, and post-stay feedback. A bot can collect the room number or booking reference where appropriate, classify the request and pass it to the correct team.</p>
<h3>Separate information from actions</h3><ul><li>Answer stable FAQs such as check-in windows, parking directions and published amenities from approved hotel information.</li><li>Send room-service or housekeeping requests to the relevant team and show that the request is awaiting confirmation.</li><li>Route refunds, billing disputes, safety issues and room changes to a human.</li><li>Do not expose guest or booking details until the workflow has verified the guest appropriately.</li></ul>
<p>Meta's business messaging guidance describes reservations, customer support and utility updates as business messaging use cases. A hotel should connect those messages to its actual front-desk and property-management process rather than imply that a chat reply itself changes a reservation. <a href="https://www.facebook.com/business/learn/lessons/whatsapp-business-strategy-lesson" target="_blank" rel="noopener noreferrer">Meta Blueprint: WhatsApp Business messaging strategy</a>.</p></section>`
  },
  "/whatsapp-bot-for-ecommerce": {
    title: "Ecommerce WhatsApp Chatbot | Product & Order Support",
    desc: "Plan ecommerce WhatsApp automation for product discovery, order questions, delivery updates and support, using verified store data and clear human escalation.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Connect product discovery to post-purchase support</h2>
<p>An ecommerce conversation can start with a product question and continue through availability, order placement, delivery and returns. A strong flow identifies the customer's intent first, then retrieves only the product or order information the connected store integration can verify.</p>
<h3>What to automate—and what to verify</h3><ul><li>Use current catalogue data for product names, variants, prices and availability.</li><li>Ask for an order reference before showing order-specific information.</li><li>Send delivery updates only when the order or carrier system reports a real status.</li><li>Explain return and refund rules accurately, and route disputes or exceptions to staff.</li><li>Use consent-based, relevant follow-ups; do not treat every abandoned cart as permission for unlimited promotional messages.</li></ul>
<p>Meta's 2026 business messaging report says 72.4% of surveyed consumers were more likely to purchase from a brand that offers messaging. That is a reported survey response, not a guaranteed conversion lift. The practical takeaway is to make product and support conversations useful, accurate and easy to complete. <a href="https://whatsappbusiness.com/resources/resource-library/state-of-business-messaging/" target="_blank" rel="noopener noreferrer">Read the report and methodology</a>.</p></section>`
  },
  "/whatsapp-mini-store": {
    title: "WhatsApp Mini Store Builder | Catalog & Cart | FlowBot",
    desc: "Build a WhatsApp mini store with a product catalog, multi-item cart and order collection. Connect your chosen payment process.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Make the cart and order status unambiguous</h2>
<p>A chat-based store should show customers exactly what is in the cart before collecting delivery details. Include product variant, quantity, unit price and the order total where those values are available. Let customers change quantities or remove items before submitting the order.</p>
<p>Keep the order states distinct: cart prepared, order request submitted, business accepted, payment pending and payment confirmed. A payment link being sent is not proof of payment. Connect confirmation to the payment provider or have staff verify it before marking an order paid.</p>
<p>Meta's business messaging research highlights the value customers place on messaging throughout discovery, purchase and support. Use that opportunity to reduce friction, not to hide checkout conditions. <a href="https://whatsappbusiness.com/resources/resource-library/state-of-business-messaging/" target="_blank" rel="noopener noreferrer">Meta/Kantar business messaging research</a>.</p></section>`
  },
  "/shopify-whatsapp-integration": {
    title: "Shopify WhatsApp Integration | Store Automation",
    desc: "Connect Shopify data to WhatsApp workflows for product and order tasks. Review supported actions, permissions and event triggers before launch.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Choose the right Shopify workflow before connecting</h2>
<p>Start by separating read operations from write operations. Product lookup and order-status retrieval help answer customer questions; creating a product or draft order changes store data and should be protected by validation and an approval step where needed.</p>
<h3>Integration checks for a safe rollout</h3><ul><li>Grant only the Shopify permissions required for the actions you intend to use.</li><li>Test with a development store or low-risk records before enabling a live workflow.</li><li>Validate variant IDs, quantities, customer details and address fields before creating records.</li><li>Log the Shopify response and show a clear failure path if the API rejects an action.</li><li>Do not describe a draft order as a completed checkout or a payment as settled unless Shopify confirms it.</li></ul>
<p>Meta's business messaging guidance recommends connecting conversations with business systems so customers can receive relevant product and service information. The quality of the experience depends on the accuracy and permissions of the connected store data. <a href="https://www.facebook.com/business/learn/lessons/whatsapp-business-strategy-lesson" target="_blank" rel="noopener noreferrer">Meta Blueprint</a>.</p></section>`
  },
  "/whatsapp-bot-templates": {
    title: "WhatsApp Chatbot Templates | Restaurant & Ecommerce",
    desc: "Explore WhatsApp chatbot templates for restaurant, hotel and ecommerce workflows. Adapt the steps, data fields and handoff rules before launch.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>How to adapt a template to your business</h2>
<p>A template is a starting workflow, not a finished integration with your menu, inventory, booking system or payment provider. Replace sample content with approved business information, connect the required data sources and check every branch before sharing the bot with customers.</p>
<ul><li>Remove options your business does not offer.</li><li>Replace example prices, opening hours and policies with verified values.</li><li>Connect order, booking or inventory actions only after testing their permissions and responses.</li><li>Add a human route for unclear requests, complaints and sensitive information.</li><li>Run test conversations for both successful and failed paths.</li></ul>
<p>Meta's automation starter guidance recommends beginning with accurate business-profile details, greeting and away messages, and reusable replies. More advanced flows should preserve that same foundation: correct information and clear expectations. <a href="https://whatsappbusiness.com/resources/resource-library/automation-101-whatsapp-business-app/" target="_blank" rel="noopener noreferrer">WhatsApp Business: Automation 101</a>.</p></section>`
  },
  "/export-whatsapp-bot-code": {
    title: "Export WhatsApp Bot Source Code | Node.js Project | FlowBot",
    desc: "Design a WhatsApp bot visually and export Node.js code. Review the files, configure provider credentials and test deployment in your environment.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>What to check before self-hosting an exported bot</h2>
<p>Code export gives developers a project they can inspect and operate, but it does not remove the work of deployment and maintenance. Before moving a bot into production, review the generated routes, environment variables, provider webhook verification, session storage, logging and error handling.</p>
<ul><li>Keep API tokens and signing secrets in environment variables, never in source control.</li><li>Configure the provider's webhook URL and verification settings for the deployed host.</li><li>Use persistent storage if the workflow needs conversation state to survive restarts.</li><li>Set up HTTPS, backups, monitoring and a process for dependency updates.</li><li>Test retries and duplicate webhook deliveries so the same customer action is not processed twice.</li></ul>
<p>Meta's platform guidance describes the WhatsApp Business Platform as an API that can integrate with business systems and automate conversations. The exported project still needs correct provider setup and operational controls. <a href="https://www.facebook.com/business/learn/lessons/whatsapp-business-strategy-lesson" target="_blank" rel="noopener noreferrer">Meta Blueprint: WhatsApp Business Platform</a>.</p></section>`
  },
  "/alternatives": {
    title: "WhatsApp Chatbot Builder Alternatives | FlowBot",
    desc: "Compare WhatsApp bot builders by workflow design, provider choice, code export, integrations, pricing and support before choosing a platform.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Compare platforms against your actual requirements</h2>
<p>There is no single best chatbot platform for every business. A marketing team may prioritize campaign tools and shared inboxes; an agency may need reusable client workspaces; a developer may care more about webhooks, API access and source-code ownership. Compare current plan limits and contract terms directly with each vendor because features and prices change.</p>
<div class="table-wrap"><table><thead><tr><th>What to compare</th><th>Questions to ask</th></tr></thead><tbody>
<tr><td>Channel and provider</td><td>Which WhatsApp connection methods are supported, and who owns the provider account?</td></tr>
<tr><td>Workflow control</td><td>Can you branch, validate inputs, call APIs and hand off to a person?</td></tr>
<tr><td>Portability</td><td>Can you export flows or source code, and what dependencies remain?</td></tr>
<tr><td>Operations</td><td>What analytics, logs, collaboration and support are included in each plan?</td></tr>
<tr><td>Total cost</td><td>Include platform fees, WhatsApp conversation charges, AI usage, hosting and implementation.</td></tr>
</tbody></table></div>
<p>Meta's own business messaging guidance covers both basic app automations and the more extensible Business Platform. This distinction matters when comparing a lightweight inbox tool with an API-driven bot builder. <a href="https://www.facebook.com/business/learn/lessons/whatsapp-business-strategy-lesson" target="_blank" rel="noopener noreferrer">Meta Blueprint: WhatsApp Business strategy</a>.</p></section>`
  },
  "/chatbot-flow-builder": {
    title: "Chatbot Flow Builder | Visual No-Code Conversation Design",
    desc: "Design chatbot conversations as visual flows, connect conditions and actions, test paths in a simulator and route exceptions to your team before publishing.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Design for the paths customers actually take</h2>
<p>A visual flow is useful when it makes the conversation easier to inspect and maintain. Keep each step focused: ask one clear question, validate the answer, store the required value and show the customer what happens next. Add branches for common responses and a safe fallback for anything the flow does not recognize.</p>
<h3>Test more than the happy path</h3><ul><li>Try every button and condition, including empty or unexpected input.</li><li>Check that collected values reach the correct later steps.</li><li>Test timeouts, repeated messages and users returning to an earlier step.</li><li>Verify API failures and handoff routes rather than leaving customers at a dead end.</li></ul>
<p>Google's current Search guidance favors pages that answer a complete user need with clear structure and useful original information. This page therefore focuses on the practical design and testing work behind a reliable flow, rather than repeating generic “drag and drop” claims. <a href="https://developers.google.com/search/docs/fundamentals/ai-optimization-guide" target="_blank" rel="noopener noreferrer">Google Search Central: AI optimization guide</a>.</p></section>`
  },
  "/whatsapp-bots-for-clients": {
    title: "WhatsApp Bots for Clients | Agency & Freelancer Guide",
    desc: "Build WhatsApp bots for clients. Scope workflows, confirm provider access, get approval, document handover and define ongoing support.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>A repeatable delivery process for client projects</h2>
<p>Start each engagement with a short discovery brief: customer intents, business rules, integrations, message templates, escalation contacts and success criteria. Demonstrate the workflow with sample data before requesting production credentials or enabling live customer traffic.</p>
<ol><li>Agree on scope, exclusions and who owns the WhatsApp Business account.</li><li>Build the flow with sample data and document required integrations.</li><li>Run client acceptance tests for successful, invalid and exceptional paths.</li><li>Obtain written approval before connecting production accounts.</li><li>Hand over credentials securely, deployment notes and a change log.</li><li>Define monitoring, incident response and ongoing maintenance separately.</li></ol>
<p>Meta's business messaging guidance emphasizes useful customer conversations and the ability to connect messaging with internal systems. For an agency, that means selling a maintained business process—not simply delivering a chatbot canvas. <a href="https://www.facebook.com/business/learn/lessons/whatsapp-business-strategy-lesson" target="_blank" rel="noopener noreferrer">Meta Blueprint</a>.</p></section>`
  },
  "/whatsapp-bot-for-developers": {
    title: "WhatsApp Bot Development | Node.js Export & Webhooks",
    desc: "Build WhatsApp bot workflows visually, inspect the generated Node.js project and connect provider webhooks, APIs and persistent state in your own deployment.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Production concerns developers should verify</h2>
<p>A working local conversation is only one part of a production WhatsApp integration. Review webhook signature or verification handling, idempotency, retries, provider rate limits, session persistence, observability and the provider's current messaging policies.</p>
<ul><li>Keep provider-specific payload handling behind a clear adapter boundary.</li><li>Validate webhook requests before processing customer events.</li><li>Make state transitions idempotent so webhook retries do not duplicate orders or tickets.</li><li>Log correlation IDs and failures without exposing tokens or unnecessary customer data.</li><li>Separate deterministic business rules from optional AI-generated responses.</li></ul>
<p>Meta describes the WhatsApp Business Platform as supporting programmatic interactions and integration with business systems. Its API flexibility also means developers remain responsible for secure credentials, reliable webhooks and policy-compliant messaging. <a href="https://www.facebook.com/business/learn/lessons/whatsapp-business-strategy-lesson" target="_blank" rel="noopener noreferrer">Meta Blueprint platform overview</a>.</p></section>`
  },
  "/global-lead-finder": {
    title: "B2B Lead Research Tool | Global Lead Finder | FlowBot",
    desc: "Research B2B customers from public sources. Define an ideal customer profile, review evidence and organize leads for human qualification.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Use public evidence to qualify a prospect—not just collect a name</h2>
<p>A useful lead record should explain why a company may fit your offer. Start with an ideal customer profile, identify observable buying or growth signals, and retain the public source that supports each important claim. Treat missing contact details as missing; do not infer personal emails or invent decision-maker identities.</p>
<h3>Before contacting a researched business</h3><ul><li>Check that the company and its website are still active.</li><li>Confirm that the source supports the industry, location or business signal shown.</li><li>Separate verified public business contacts from inferred or unavailable details.</li><li>Respect local privacy, direct-marketing and platform rules, including opt-out requests.</li><li>Have a person review relevance and message context before outreach.</li></ul>
<p>LinkedIn's public B2B sales playbook recommends account research and understanding the buyer's business context before outreach. FlowBot's research workflow should support that judgment with source evidence, not replace it. <a href="https://business.linkedin.com/sell/resources/b2b-sales-playbook" target="_blank" rel="noopener noreferrer">LinkedIn B2B Sales Playbook</a>.</p></section>`
  },
  "/b2b-lead-generation-playbook": {
    title: "B2B Lead Generation Playbook | ICP, Research & Qualification",
    desc: "Build a B2B lead generation process around an ideal customer profile, public-source research, buying signals, evidence checks and human qualification.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Make the research reproducible</h2><p>For every campaign, record the ICP version, countries, source categories, date checked, inclusion rules and exclusions. This lets a second researcher understand why a company was included and reproduce the search without silently changing the target market.</p><p>LinkedIn's B2B Sales Playbook is useful background for account prioritization and buyer context. Use it as a framework, then validate each company against its own public website and current evidence. <a href="https://business.linkedin.com/sell/resources/b2b-sales-playbook" target="_blank" rel="noopener noreferrer">Read LinkedIn's B2B Sales Playbook</a>.</p></section>`
  },
  "/how-to-find-b2b-leads-without-buying-a-database": {
    title: "How to Find B2B Leads Without Buying a Database",
    desc: "Find potential B2B customers through company websites, public registries, industry directories and news. Verify each record and respect outreach rules.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Use a source hierarchy, not one giant search query</h2><p>Begin with official company pages and government or regulator registries for identity. Use trade associations, event exhibitor lists, procurement notices and reputable business reporting to discover relevant companies or timely signals. Search snippets are discovery aids; open the original source and save its URL before treating a detail as evidence.</p><p>Hunter's documentation explains that email discovery and verification are separate processes and that source transparency matters. If an email is important to the campaign, verify it with an appropriate service and label the result accurately rather than assuming that a guessed pattern is valid. <a href="https://help.hunter.io/en/articles/1922677-how-does-hunter-find-email-addresses" target="_blank" rel="noopener noreferrer">Hunter: how email addresses are found and verified</a>.</p></section>`
  },
  "/b2b-lead-research-sop-template": {
    title: "B2B Lead Research SOP Template | Sources, Evidence & QA",
    desc: "A practical SOP for B2B lead research: define ICP rules, select public sources, capture evidence, deduplicate records and run compliance and quality checks.",
    lastmod: "2026-12-20",
    section: `<section class="doc"><h2>Add an evidence and compliance gate to the SOP</h2><p>Before a record is marked ready, require a source URL, a checked date, a reason for ICP fit and a confidence label. A second reviewer should sample records, verify that contact details are public business information and remove duplicates or unsupported claims.</p><p>Keep the outreach decision separate from research collection. A public web page does not automatically grant permission to send marketing messages; apply the privacy, electronic-marketing and opt-out rules that govern the recipient's location. LinkedIn's prospecting playbook offers useful context for researching accounts before outreach. <a href="https://business.linkedin.com/sell/resources/b2b-sales-playbook" target="_blank" rel="noopener noreferrer">LinkedIn B2B Sales Playbook</a>.</p></section>`
  }
};

function apply(pages) {
  for (const page of pages) {
    const update = updates[page.path];
    if (!update) continue;
    page.title = update.title;
    page.desc = update.desc;
    page.lastmod = update.lastmod;
    if (update.section && !page.body.includes('data-seo-refresh="2026-12"')) {
      page.body += update.section.replace('<section class="doc">','<section class="doc" data-seo-refresh="2026-12">');
    }
  }
  return pages;
}
module.exports = { apply };
