// Read-only, source-backed knowledge tools for FlowBot MCP clients.
// Keep this file aligned with backend/block-catalog.js and backend/docs.js.
const docs = require("../../docs");
const assistant = require("../../assistant");
const blockCatalog = require("../../block-catalog");

function htmlToText(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|tr|li|section|table|pre)>/gi, "\n")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n").trim();
}

const pages = () => docs.DOCS.map((doc) => ({
  slug: doc.slug,
  title: doc.h1 || doc.title,
  path: docs.docPath(doc),
  description: doc.desc,
  text: htmlToText(doc.body),
}));

function getBlockCatalog() {
  return {
    builtInTypes: blockCatalog.BLOCKS.map((block) => block[0]),
    blocks: blockCatalog.listBlocks(),
    customStepKinds: blockCatalog.STEP_KINDS,
    generationCatalog: assistant.CATALOG,
    portRules: blockCatalog.PORT_RULES,
    note: "FlowBot assigns canvas x/y coordinates automatically from the final graph. Keep edge fromPort values aligned with the source block output dots; each edge is rendered as a wire from that exact dot to the target block.",
    sourceOfTruth: ["backend/block-catalog.js", "backend/assistant.js", "backend/docs.js"],
  };
}

function getIntegrationCatalog() {
  return [
    {
      id: "whatsapp_mini_store",
      label: "Native WhatsApp Mini Store",
      setupDoc: "block-functionality",
      overviewDoc: "ai-features",
      workflowBlocks: ["store_catalog", "cart", "order_billing", "ai_shopping_assistant", "payment_gateway", "payment_link"],
      howItWorks: [
        "Store Catalog sends product cards configured in the builder; it does not query a live inventory system.",
        "Catalog capacity is plan-based: Free supports 3 products per Store Catalog block; Starter supports 20 and Scale supports 100. Each product supports one image, and multiple catalog blocks share the same cart.",
        "Multiple Store Catalog blocks and AI Shopping Assistant use the same customer session cart; Cart displays the shared cart and supports quantity changes/removal and checkout continuation.",
        "Connect Cart to address/order confirmation and then Payment Gateway or Payment Link as appropriate.",
        "Order & Billing is a separate itemised-list journey with up to 100 products per list and separate customer-facing priceShown and billing priceUsed values.",
        "Native Mini Store products are not automatically imported from Shopify Admin."
      ],
      safety: ["Never invent product names, prices, specifications, stock or payment status. Use configured catalog data and live integrations only where supported."]
    },
    {
      id: "ai_shopping_assistant",
      label: "AI Shopping Assistant",
      setupDoc: "ai-features",
      relatedDocs: ["block-functionality"],
      workflowBlocks: ["ai_shopping_assistant", "store_catalog", "cart"],
      howItWorks: [
        "The block uses FlowBot-managed Sarvam; the merchant configures only greeting and business instructions. No customer AI API key, provider or model is required in this block.",
        "It searches products configured across the flow's Store Catalog blocks and grounds recommendations in their names, prices, descriptions and specifications. It does not check live inventory.",
        "Each recommended product is rendered in order as image (when available), name and price, description, specifications, then its own Add to Cart action before the next product. Selected products are added to the same session cart used by Store Catalog and Cart. Customers can Find more products or Finish shopping; finishing routes directly to the Cart block.",
        "The assistant must never invent products, prices, availability or product attributes. If no configured product matches, say so and offer a useful next step.",
        "The assistant has no global three-product recommendation cap: it can recommend matching products across all configured Store Catalog blocks. Each individual Store Catalog block still supports at most 3 configured products."
      ],
      limits: ["Each source Store Catalog block remains limited to 3 configured products and one image per product.", "The shared customer cart may aggregate selections from multiple catalog blocks."]
    },
    {
      id: "ai_takeover",
      label: "AI Takeover",
      setupDoc: "ai-features",
      relatedDocs: ["block-functionality"],
      workflowBlocks: ["ai_takeover"],
      howItWorks: [
        "AI Takeover is an optional AI-controlled navigation block. It can choose and execute allowed blocks from the existing workflow, then continue routing on later customer messages.",
        "Its exact configuration fields and output behavior must be read from get_block_details for ai_takeover and the current block catalog.",
        "Sensitive actions are disabled by default and require the explicit allowSensitiveActions setting; keep them disabled unless the business owner has reviewed the consequences.",
        "Respect maxSteps and the configured limit/error messages. Validate and simulate the surrounding flow before activation."
      ],
      safety: ["Never activate a bot or execute a real-world sensitive action from MCP/Sidekick. Creating or editing a bot only saves an inactive draft."]
    },
    {
      id: "shopify",
      label: "Shopify Admin integration",
      setupDoc: "shopify",
      workflowBlocks: ["shopify_trigger", "shopify_list_products", "shopify_search_products", "shopify_get_product", "shopify_get_inventory", "shopify_create_product", "shopify_update_product", "shopify_list_orders", "shopify_get_order", "shopify_update_order", "shopify_add_order_tags", "shopify_create_draft_order", "shopify_action"],
      connection: "Connect the merchant's own store in FlowBot Integrations using OAuth. MCP can only see stores connected to the authenticated FlowBot account.",
      triggers: ["order_created", "order_updated", "order_paid", "order_cancelled", "order_fulfilled", "product_created", "product_updated", "product_deleted"],
      simulator: "List Products and Search Products read the account's last synced product cache. Other Shopify actions are blocked in simulation. Live writes are only executed by an activated workflow and the connected store's granted scopes.",
      limits: ["Manual product sync: up to 1,000 products per request", "List/search actions return at most 20 results with a cursor", "Inventory is read-only", "Product writes cover title, description and status only", "Order writes cover note, tags and draft-order creation", "Draft order is not a completed checkout", "No Shopify Storefront cart or hosted checkout redirect", "Webhook-triggered workflows do not automatically send outbound WhatsApp messages", "Shopify Admin sync does not automatically populate the native Mini Store"]
    },
    {
      id: "payments",
      label: "Payment Gateway and Payment Link",
      setupDoc: "payments",
      workflowBlocks: ["payment_gateway", "payment_link"],
      rules: ["Payment Gateway uses the bot owner's own Razorpay or Stripe account.", "Gateway keys and webhook secrets remain in FlowBot Payment settings and are never exposed through MCP.", "Payment Gateway port 0 is paid; port 1 is failed/expired/cancelled.", "Payment Link shares a static URL and does not independently verify payment."]
    },
    {
      id: "ai_reply",
      label: "AI Reply and custom AI steps",
      setupDoc: "ai-features",
      workflowBlocks: ["ai_reply", "custom"],
      rules: ["AI Reply and custom AI steps are optional AI features; ordinary deterministic workflow execution does not require AI.", "Use the exact current config schema from get_block_details. Never invent or embed provider API keys.", "Keep secrets in the supported server-side/provider settings, never in generated flow text or publicly shared configs."]
    },
    {
      id: "ai_employee",
      label: "AI Employee, AI Employee Pro and AI Sales Employee",
      setupDoc: "ai-employee",
      relatedDocs: ["ai-features", "blocks", "block-functionality"],
      workflowBlocks: ["ai_employee", "ai_employee_sarvam", "ai_employee_pro", "ai_sales_employee", "image_reader"],
      capabilities: [
        "Use the existing configured FlowBot AI provider; no separate customer API key is entered in the block.",
        "Business instructions and the whole flow canvas form the operating manual. Structured Flow facts and uploaded business-knowledge PDF passages ground answers.",
        "Customer memory stores task-related details under the block capture instructions; owners can inspect records and edit verified answers in the Learning Center.",
        "AI Employee Pro adds owner-approved learning, daily owner updates, learned record-field schema, customer recall, appointment reminders and incoming WhatsApp invoice/document PDF reading.",
        "The built-in calendar/clock scheduler is used when business instructions or uploaded knowledge require an availability check; enabling it alone does not force every request through a scheduler.",
        "AI Employee, AI Employee Pro and AI Sales Employee all use the same owner-connected Google Sheets workspace. Each can inspect spreadsheets, map customer facts to actual worksheet headers, search for an existing record before appending, and add/update records only when business rules say the information should be tracked.",
        "All four employee block types (ai_employee, ai_employee_sarvam, ai_employee_pro and ai_sales_employee) can use Google Sheets read and edit actions through the same account-scoped connection. Supported operations include spreadsheet/sheet discovery, reads, writes, append, row search/update/delete, range clear, and sheet add/delete/rename. Destructive actions require explicit owner intent and confirmation."
      ],
      googleSheets: {
        connection: "Connect Google from FlowBot Integrations while signed in to the same FlowBot account. The connection is account-scoped and shared by AI Employee, AI Employee Pro and AI Sales Employee blocks in that account.",
        supportedActions: ["list_spreadsheets", "list_sheets", "read", "read_range", "write", "write_range", "append_rows", "find_rows", "update_rows", "delete_rows", "delete_row", "clear_range", "sort_range", "expiring_soon", "add_sheet", "delete_sheet", "rename_sheet"],
        rules: ["Flow/PDF Google Sheets links are preferred when configured; inspect real sheet names, headers and sample rows before choosing columns.", "Search for an existing customer/lead/order before appending; update a clear match instead of creating duplicates.", "Only customer-specific facts from the conversation or verified sheet rows may be written; never invent missing values.", "Normal greetings and informational questions do not trigger writes.", "Ask one focused clarification if multiple sheets or rows are materially plausible.", "Never delete rows, delete sheets or clear ranges without explicit owner intent and a unique target."]
      },
      safety: ["Never expose Google OAuth refresh tokens, access tokens, payment secrets or provider credentials.", "MCP bot creation/update saves drafts only; it does not activate bots or send WhatsApp messages.", "Do not infer a booking is confirmed unless the scheduler or business rules confirm it."]
    },
    {
      id: "image_reader",
      label: "Image Reader",
      setupDoc: "block-functionality",
      relatedDocs: ["ai-employee"],
      workflowBlocks: ["image_reader"],
      howItWorks: ["Reads an incoming customer image using the configured vision provider and stores the extracted description/text in the configured session variable (default image_text).", "Output port 0 is successful reading; output port 1 is a read failure or the configured retry/skip path.", "The block can show the extracted text to the customer or keep it internal for later conditions and API steps.", "Configure retry, skip and failure messages so a customer can continue if they cannot provide a readable photo."],
      safety: ["Do not infer details that are not visible. Treat unclear text or numbers as uncertain and ask the customer to resend a clearer image.", "Vision usage may incur an additional AI call; never claim a photo was processed unless the action succeeds."]
    },
    {
      id: "google_sheets",
      label: "Google Sheets",
      setupDoc: "ai-employee",
      relatedDocs: ["ai-employee"],
      workflowBlocks: ["ai_employee", "ai_employee_sarvam", "ai_employee_pro", "ai_sales_employee"],
      connection: "Connect the owner Google account from FlowBot Integrations. MCP and AI Employee use the same per-FlowBot-account connection.",
      supportedActions: ["list_spreadsheets", "list_sheets", "read", "read_range", "write", "write_range", "append_rows", "find_rows", "update_rows", "delete_rows", "delete_row", "clear_range", "sort_range", "expiring_soon", "add_sheet", "delete_sheet", "rename_sheet"],
      rules: ["Use actual worksheet headers, not guessed column names.", "Prefer spreadsheet URLs referenced by the current bot Flow/PDF knowledge.", "Find existing rows before appending to avoid duplicates.", "Only write facts supplied by the user/customer or verified in the sheet.", "Require explicit confirmation for destructive actions."]
    },
    {
      id: "inbox_support",
      label: "Inbox, live chat handover and resolver tickets",
      setupDoc: "inbox-and-testing",
      relatedDocs: ["inbox-and-testing", "go-live"],
      workflowBlocks: ["human_handoff", "human_handoff_resolver"],
      rules: [
        "The Inbox is the human-support workspace for reviewing customer conversations and taking over a chat; do not confuse it with the customer-facing flow canvas.",
        "The human_handoff block marks a session as handed to a human. The human_handoff_resolver block pauses that customer's bot and resumes only after the authorized resolver sends the matching #TICKET_ID command to the bot number.",
        "Never invent a ticket ID, resolver identity or customer conversation. Use live account tools only when they are actually exposed and authorized; documentation knowledge alone does not grant Inbox access.",
        "Do not claim that an MCP action has sent a WhatsApp message or resolved a ticket unless a dedicated live tool confirms that action."
      ]
    },
    {
      id: "broadcasts_analytics_testing",
      label: "Broadcasts, funnel analytics and workflow testing",
      setupDoc: "inbox-and-testing",
      relatedDocs: ["inbox-and-testing", "blocks"],
      rules: [
        "Broadcasts are outbound campaign messages to the owner's eligible audience; distinguish campaign scheduling/status from ordinary one-to-one customer replies.",
        "Before advising on a broadcast, check audience eligibility, WhatsApp provider/template rules, timing and the owner's intended recipients. Never imply a broadcast was sent from a documentation-only tool.",
        "Funnel analytics describe observed flow progression and drop-off; do not invent conversion rates or customer counts without live analytics data.",
        "Time Machine and Chaos Test are testing tools. Simulations must not be represented as real customer activity or live WhatsApp delivery."
      ]
    },
    {
      id: "scheduler_business_hours",
      label: "Appointments, scheduler and business timezone rules",
      setupDoc: "ai-employee",
      relatedDocs: ["ai-employee", "blocks"],
      workflowBlocks: ["appointment", "booking_confirm", "business_hours", "ai_employee", "ai_employee_pro", "ai_sales_employee"],
      rules: [
        "Use the business timezone configured by the owner when interpreting opening hours, appointment availability and booking times; do not silently substitute the server timezone.",
        "Business Hours supports configured timezone windows, including overnight ranges, and routes open/closed. Appointment and Booking Confirm blocks are separate workflow steps; inspect their live schemas before wiring them.",
        "AI Employee scheduler booking tools are owner-scoped. List bookings only for the requested date range and update only the selected booking status; status updates do not themselves send a customer notification.",
        "Do not promise an appointment until the configured availability/restriction rules and any required human confirmation have been satisfied."
      ]
    },
    {
      id: "whatsapp_channels",
      label: "WhatsApp provider channels",
      setupDoc: "go-live",
      supportedProviders: ["Meta WhatsApp Cloud API", "Twilio", "Green API", "Whapi.cloud", "Whinta"],
      rules: ["Provider capabilities differ; do not assume every provider supports every native interactive message type.", "FlowBot is currently WhatsApp-first. Instagram automation is not an available channel or MCP integration in this catalog."]
    }
  ];
}

module.exports = { pages, getBlockCatalog, getIntegrationCatalog, htmlToText };
