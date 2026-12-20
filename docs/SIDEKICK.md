# FlowBot Sidekick — integration, usage and knowledge guide

FlowBot owns the Sidekick launcher, chat panel and authenticated Vercel API gateway. The independent Sidekick agent runs as a Cloudflare Worker in the `Aditya-132/FlowBot_Sidekick` repository. The agent uses the authenticated user's delegated FlowBot MCP access; it is not a shared admin agent.

## What Sidekick can do

- Explain FlowBot blocks, settings, supported providers, integrations and documentation in the user's language.
- Help plan and troubleshoot a workflow using live FlowBot schemas and documentation.
- Create a new bot as an inactive draft, validate its graph and safely simulate it.
- Inspect an existing bot and propose changes. Existing-bot edits require explicit user confirmation before `update_bot`.
- Discover the tools currently exposed by the FlowBot MCP server at request time. It must not assume a stale hard-coded tool list. The current MCP includes AI Employee workspace/memory tools and account-scoped Google Sheets actions.
- Search the indexed FlowBot repository docs and source as a secondary knowledge source; live MCP schemas and docs take precedence for current product behavior.

## How a request works

1. The browser sends the chat message to same-origin `POST /api/sidekick/chat` with the normal FlowBot session.
2. The FlowBot Vercel backend authenticates the user, creates a temporary user-scoped MCP credential and signs a short-lived assertion.
3. The backend forwards the request to the Sidekick Worker. The browser never receives the service secret, assertion or MCP token.
4. The Worker verifies the assertion, discovers live MCP tools and calls FlowBot using the delegated user's access.
5. For product-specific requests, Sidekick first reads live FlowBot knowledge, block schemas and relevant documentation; it then performs allowed bot actions.
6. The Worker returns a readable answer. Internal tool-call syntax and credentials must never be shown to the user.

## User guide

- Open FlowBot and select **Ask Sidekick** from the launcher.
- Ask in natural language, including Hindi or Hinglish. For example: “Mere grocery store ke liye WhatsApp bot bana, catalog aur cart ke saath.”
- Give the business details that affect the workflow, such as product categories, customer questions and checkout steps.
- Sidekick should create an inactive draft, validate it and simulate key paths. Review the draft in the builder.
- Configure provider credentials and integrations only in their secure FlowBot settings.
- Connect the WhatsApp provider, test with your own test number, then activate/publish manually in FlowBot.
- For an existing bot, describe the requested change. Sidekick should inspect it, explain the proposed edit and wait for your confirmation before saving.

## Current feature knowledge

- The canonical block catalog is `backend/block-catalog.js`; MCP returns it dynamically through `get_flowbot_knowledge`, `get_block_reference`, `list_blocks`, `search_blocks` and `get_block_details`.
- The full user-facing docs are defined in `backend/docs.js` and served through `search_flowbot_docs` and `get_flowbot_doc`.
- Mini Store uses `store_catalog` + `cart`; Free supports 3 products per Store Catalog block, Starter 20 and Scale 100; one image per product. Multiple catalog blocks share the same cart.
- AI Shopping Assistant uses FlowBot-managed Sarvam, reads configured catalog products and adds selected items to the shared cart. It does not check live inventory or invent product details. Follow the current live integration reference for recommendation limits.
- Order & Billing supports up to 100 items per list and distinguishes customer-facing `priceShown` from billing `priceUsed`.
- Shopify is a separate OAuth-connected Admin API integration. Simulator supports cached List/Search Products only; other Shopify actions are blocked in simulation. Shopify sync does not populate the native Mini Store.
- AI Takeover is optional AI-controlled flow navigation. Its live schema defines settings; sensitive actions are disabled by default.
- AI Employee types are ai_employee, ai_employee_sarvam, ai_employee_pro and ai_sales_employee; Pro/Sales add owner learning, daily updates, customer recall, booking reminders and incoming invoice/document PDF reading.
- The standalone image_reader block reads customer photos into a session variable and exposes success/failure outputs; use get_block_details for its exact config and ports.
- AI Employee uses the FlowBot account's connected Google Sheets connection. It inspects actual worksheet names, headers and rows; searches before appending; updates clear matches; and does not write on ordinary greetings or information questions.
- MCP tools can inspect employee workspaces, customer records/history and verified answers, manage verified knowledge and Pro daily updates, and run Google Sheets actions. Destructive Sheets actions require explicit confirmation.
- Employee MCP tool names: `list_ai_employees`, `get_ai_employee_workspace`, `list_ai_employee_records`, `get_ai_employee_record_history`, `save_ai_employee_verified_answer`, `update_ai_employee_verified_answer`, `retire_ai_employee_verified_answer`, `add_ai_employee_daily_update` and `delete_ai_employee_daily_update`. Google Sheets uses `google_sheets_action`. Scheduler bookings use `list_ai_employee_bookings` and `update_ai_employee_booking_status`.
- FlowBot currently supports WhatsApp providers Meta Cloud API, Twilio, Green API, Whapi.cloud and Whinta. Instagram automation is not currently available as a FlowBot channel/MCP integration.

## Safety and permissions

Sidekick may explain FlowBot, create inactive drafts, validate graphs and run safe simulations. It must not activate a bot, send live WhatsApp messages, run live Shopify writes, change provider credentials or reveal secrets. Existing bot edits require explicit user confirmation. Keep all workflow operations behind FlowBot's per-user MCP authorization and ownership checks.

## Vercel environment

Set these variables in the FlowBot Vercel project (server-side only, Production and Preview as needed):

- `SIDEKICK_WORKER_URL`: deployed Cloudflare Worker base URL, without a path.
- `SIDECAR_SERVICE_SECRET`: the same high-entropy secret configured in Cloudflare Worker using `wrangler secret put SIDECAR_SERVICE_SECRET`.

Never expose either value in frontend variables or source control.

## Deploy and verify

1. Deploy the FlowBot application with the authenticated Sidekick gateway.
2. Configure `SIDEKICK_WORKER_URL` and `SIDECAR_SERVICE_SECRET` in Vercel.
3. In the Sidekick Worker, configure `SIDECAR_SERVICE_SECRET` and `GITHUB_WEBHOOK_SECRET`.
4. Configure the FlowBot repository's push webhook to `POST https://<worker-domain>/webhooks/github`, with the matching webhook secret and push events for `main`.
5. Deploy the Worker and verify `GET /health` reports the latest indexed FlowBot commit.
6. Sign in, open Ask Sidekick, ask a documentation question, then ask it to explain a current block.
7. Ask it to create a draft bot; confirm validation/simulation and verify no live bot is activated.
8. Confirm browser network responses never contain MCP tokens, signed assertions or service secrets.

## Keep knowledge current

When a feature changes:
1. Update the canonical block entry and output-port behavior in `backend/block-catalog.js`.
2. Update the actual user guide and detailed behavior in `backend/docs.js`; update `MCP.md` and `llms.txt` for AI clients.
3. Update integration rules in `backend/plugins/mcp/knowledge.js` if the feature has special setup, simulation or safety constraints. Add or update MCP tools in `backend/plugins/mcp/mcp.js` when owners need the feature through Claude; preserve user/bot/node ownership checks and destructive-action confirmation.
4. Add/update engine and MCP tests.
5. Merge the FlowBot change to `main`. Sidekick's GitHub webhook indexes the new commit and refreshes docs/source in D1.
6. Confirm `/health` and authenticated `/v1/knowledge/status` show the expected commit and indexed file count.
7. Sidekick should use live MCP schemas and docs first; D1 indexed source is supporting context, not a substitute for live account data.

The knowledge index is not a live database of customer bots, credentials, orders or conversations. It stores public product documentation/source only. Account-specific information must be retrieved through the authenticated MCP tools.
