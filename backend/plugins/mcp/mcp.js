// FlowBot remote MCP endpoint with dedicated, revocable access tokens.
const express = require("express");
const crypto = require("crypto");
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { z } = require("zod");
const store = require("../../store");
const { handleMessage } = require("../../engine");
const payments = require("../../payments");
const knowledge = require("./knowledge");
const googleSheets = require("../../google-sheets");
const employeeTypes = require("../../ai-employee-types");
const blockCatalog = require("../../block-catalog");
const { layout: layoutFlow, completeConnections } = require("../../assistant");

const router = express.Router();
const tokenRouter = express.Router();
let schemaPromise;

function ensureSchema() {
  if (!schemaPromise) {
    schemaPromise = store.pool.query(`
      CREATE TABLE IF NOT EXISTS mcp_tokens (
        id BIGSERIAL PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_used_at TIMESTAMPTZ,
        revoked_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS mcp_tokens_user_idx ON mcp_tokens (user_id, revoked_at);
    `).catch((error) => { schemaPromise = null; throw error; });
  }
  return schemaPromise;
}

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");
const owns = (flow, userId) => !!flow && flow.userId === userId;
const result = (value) => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
const fail = (message) => ({ content: [{ type: "text", text: message }], isError: true });

async function requireMcpToken(req, res, next) {
  try {
    await ensureSchema();
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (token.startsWith("fbo_")) {
      const oauth = require("./oauth");
      const userId = await oauth.authenticateAccessToken(token);
      if (!userId) {
        res.set("WWW-Authenticate", 'Bearer resource_metadata="' + (process.env.PUBLIC_URL || process.env.APP_URL || "https://flochatbot.com").replace(/\/$/, "") + '/.well-known/oauth-protected-resource/mcp"');
        return res.status(401).json({ error: "invalid or expired OAuth access token" });
      }
      req.mcpUserId = userId;
      return next();
    }
    if (!token.startsWith("fbm_")) {
      res.set("WWW-Authenticate", 'Bearer resource_metadata="' + (process.env.PUBLIC_URL || process.env.APP_URL || "https://flochatbot.com").replace(/\/$/, "") + '/.well-known/oauth-protected-resource/mcp"');
      return res.status(401).json({ error: "OAuth authorization required" });
    }
    const tokenHash = hashToken(token);
    const { rows } = await store.pool.query(
      "SELECT user_id FROM mcp_tokens WHERE token_hash = $1 AND revoked_at IS NULL",
      [tokenHash]
    );
    if (!rows[0]) return res.status(401).json({ error: "invalid or revoked MCP token" });
    req.mcpUserId = rows[0].user_id;
    store.pool.query("UPDATE mcp_tokens SET last_used_at = now() WHERE token_hash = $1", [tokenHash]).catch(() => {});
    next();
  } catch (error) { next(error); }
}

tokenRouter.post("/token", async (req, res, next) => {
  try {
    await ensureSchema();
    const token = "fbm_" + crypto.randomBytes(32).toString("hex");
    await store.pool.query(
      "INSERT INTO mcp_tokens (user_id, token_hash) VALUES ($1, $2)",
      [req.user.id, hashToken(token)]
    );
    const base = (process.env.PUBLIC_URL || process.env.APP_URL || "").replace(/\/$/, "");
    res.status(201).json({
      token,
      endpoint: base ? base + "/mcp" : "/mcp",
      warning: "Copy this token now. It is shown only once. Keep it private.",
    });
  } catch (error) { next(error); }
});

tokenRouter.delete("/token", async (req, res, next) => {
  try {
    await ensureSchema();
    await store.pool.query(
      "UPDATE mcp_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [req.user.id]
    );
    res.json({ ok: true, message: "All FlowBot MCP tokens have been revoked." });
  } catch (error) { next(error); }
});

function validateFlow(nodes, edges) {
  if (!Array.isArray(nodes) || !Array.isArray(edges)) return "nodes and edges must both be arrays";
  if (nodes.length < 1 || nodes.length > 150) return "a bot must contain 1-150 blocks";
  if (edges.length > 1200) return "too many connections";
  const ids = new Set();
  for (const node of nodes) {
    if (!node || typeof node.id !== "string" || !node.id || typeof node.type !== "string" || !node.type)
      return "each block needs a string id and type";
    if (!blockCatalog.getBlock(node.type)) return "unknown block type: " + node.type + "; call get_block_reference for the complete supported catalog";
    if (ids.has(node.id)) return "block ids must be unique";
    if (node.config !== undefined && (!node.config || typeof node.config !== "object" || Array.isArray(node.config)))
      return "block config must be an object";
    if (node.type === "custom") {
      const steps = node.config?.steps;
      if (!Array.isArray(steps) || steps.length < 1 || steps.length > 30) return "custom blocks need 1-30 steps";
      if (steps.some((step) => !step || !["say", "ask", "set", "api", "ai", "choice"].includes(step.kind)))
        return "custom block contains an unsupported step";
    }
    ids.add(node.id);
  }
  if (nodes.filter((node) => node.type === "welcome").length !== 1)
    return "a bot must contain exactly one Welcome block";
  for (const edge of edges) {
    if (!edge || !ids.has(edge.from) || !ids.has(edge.to)) return "a connection references a missing block";
    if (edge.from === edge.to) return "self-connections are not allowed";
    if (nodes.find((node) => node.id === edge.to)?.type === "welcome") return "Welcome cannot be a connection target";
    const source = nodes.find((node) => node.id === edge.from);
    const count = blockCatalog.outputCount(source.type, source.config || {});
    const port = edge.fromPort === undefined ? 0 : edge.fromPort;
    if (!Number.isInteger(port) || port < 0 || port >= count) return "invalid output port " + port + " for " + source.type + "; block has " + count + " output port(s)";
  }
  return null;
}

async function cachedShopifyProducts(userId, shop) {
  const domain = String(shop || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain)) throw new Error("Choose a valid connected Shopify store domain.");
  const { rows } = await store.pool.query(
    "SELECT c.products FROM shopify_product_cache c INNER JOIN shopify_connections s ON s.user_id=c.user_id AND s.shop_domain=c.shop_domain WHERE c.user_id=$1 AND c.shop_domain=$2",
    [String(userId), domain]
  );
  if (!rows.length) throw new Error("No synced Shopify products found for this connected store. Sync products from FlowBot Integrations first.");
  return Array.isArray(rows[0].products) ? rows[0].products : [];
}

async function simulatorShopifyAction(userId, config, vars = {}) {
  const action = config.action || "get_products";
  if (action !== "get_products" && action !== "search_products")
    throw new Error("MCP Simulator is read-only for Shopify. Only List Products and Search Products use the synced cache.");
  let products = await cachedShopifyProducts(userId, config.shop);
  if (action === "search_products") {
    const term = String(config.search || vars.productSearch || "").trim().toLowerCase();
    if (!term) throw new Error("Enter a product search term or map {productSearch}.");
    products = products.filter((product) =>
      [product.title, product.description, product.handle].some((value) => String(value || "").toLowerCase().includes(term))
    );
  }
  return { products: products.slice(0, 20), simulated: true };
}

function cleanReplies(replies) {
  return (replies || []).flatMap((reply) => {
    if (typeof reply !== "string") return [];
    if (reply.startsWith("__FLOWBOT_SHOPIFY_PRODUCTS__:")) {
      try { return [{ type: "shopify_products", products: JSON.parse(reply.slice("__FLOWBOT_SHOPIFY_PRODUCTS__:".length)) }]; }
      catch { return []; }
    }
    if (reply.startsWith("\u0000")) {
      if (reply.startsWith("\u0000MEDIA:")) {
        try {
          const media = JSON.parse(reply.slice(7));
          return [[media.caption || "Media", media.url].filter(Boolean).join("\n")];
        } catch { return []; }
      }
      return [];
    }
    if (reply.startsWith("\u2063MENU:")) {
      try {
        const menu = JSON.parse(reply.slice("\u2063MENU:".length));
        return [String(menu.prompt || "Choose an option") + "\n" + (menu.options || []).map((x, i) => (i + 1) + ". " + x).join("\n")];
      } catch { return []; }
    }
    return [reply];
  });
}

function buildServer(userId) {
  const server = new McpServer({ name: "flowbot", version: "1.0.0" });
  const getPlan = async () => {
    const active = await store.pool.query(
      `SELECT p.id,p.limits,p.features FROM subscriptions s JOIN plans p ON p.id=s.plan_id
        WHERE s.user_id=$1 AND s.status='active' AND s.starts_at<=now() AND s.ends_at>now()
        ORDER BY s.created_at DESC LIMIT 1`,
      [userId]
    );
    if (active.rows[0]) return active.rows[0];
    const free = await store.pool.query("SELECT id,limits,features FROM plans WHERE id='free' LIMIT 1");
    return free.rows[0] || { id: "free", limits: { catalogProductsPerBlock: 3, bots: 1 }, features: [] };
  };
  const checkEntitlements = (nodes, plan) => {
    const features = (plan.features || []).map((value) => String(value).toLowerCase());
    const inherited = features.includes("everything in starter");
    const has = (name) => features.includes(name.toLowerCase()) || (inherited && ["ai takeover","ai shopping assistant","shopify integration","data tab","bot code export"].includes(name.toLowerCase()));
    const maxCatalog = Number(plan.limits?.catalogProductsPerBlock || 3);
    for (const node of nodes || []) {
      if (node.type === "ai_takeover" && !has("AI Takeover")) return "AI Takeover requires a paid plan.";
      if (node.type === "ai_shopping_assistant" && !has("AI Shopping Assistant")) return "AI Shopping Assistant requires a paid plan.";
      if (String(node.type || "").startsWith("shopify_") && !has("Shopify integration")) return "Shopify integration requires a paid plan.";
      if (node.type === "store_catalog" && Array.isArray(node.config?.products) && node.config.products.length > maxCatalog)
        return "Your plan allows up to " + maxCatalog + " products per Store Catalog block.";
    }
    return null;
  };

  server.tool("list_bots", "List bots owned by the authenticated FlowBot account.", {}, async () => {
    try {
      const { rows } = await store.pool.query(
        "SELECT id, name, active, updated_at, jsonb_array_length(nodes) AS blocks FROM flows WHERE user_id = $1 ORDER BY updated_at DESC",
        [userId]
      );
      return result(rows.map((row) => ({ id: row.id, name: row.name, active: row.active, blocks: Number(row.blocks), updatedAt: row.updated_at })));
    } catch (error) { return fail(error.message); }
  });

  server.tool("get_bot", "Read a bot's full flowchart. Provider credentials and secrets are never returned.", {
    botId: z.string().min(1).max(64),
  }, async ({ botId }) => {
    try {
      const flow = await store.get(botId);
      if (!owns(flow, userId)) return fail("Bot not found.");
      return result({ id: flow.id, name: flow.name, nodes: flow.nodes, edges: flow.edges, provider: flow.provider, active: flow.active });
    } catch (error) { return fail(error.message); }
  });

  server.tool("create_bot", "Create a saved FlowBot draft from a complete flowchart. Use nodes shaped as {id,type,config} and edges as {from,fromPort,to}. Exactly one Welcome block is required. Missing links to otherwise disconnected blocks are repaired using valid free output ports, then every block receives left-to-right canvas coordinates with separated branch rows. Existing valid edges are preserved. The bot is not activated.", {
    name: z.string().min(1).max(60),
    nodes: z.array(z.record(z.any())).min(1).max(150),
    edges: z.array(z.record(z.any())).max(1200),
  }, async ({ name, nodes, edges }) => {
    try {
      const plan = await getPlan();
      const botCount = await store.pool.query("SELECT COUNT(*)::int AS count FROM flows WHERE user_id=$1", [userId]);
      const maxBots = Number(plan.limits?.bots ?? 1);
      if (maxBots !== -1 && Number(botCount.rows[0]?.count || 0) >= maxBots) return fail("Your plan allows " + maxBots + " bots. Upgrade to create more.");
      const entitlementError = checkEntitlements(nodes, plan);
      if (entitlementError) return fail(entitlementError);
      const error = validateFlow(nodes, edges);
      if (error) return fail(error);
      // Repair missing AI-generated links before assigning canvas coordinates.
      const connectedEdges = completeConnections(nodes, edges);
      layoutFlow(nodes, connectedEdges);
      const flow = await store.upsert({ id: crypto.randomBytes(6).toString("hex"), name: name.trim(), nodes, edges: connectedEdges, active: false, userId });
      return result({ ok: true, id: flow.id, name: flow.name, blocks: flow.nodes.length, active: false });
    } catch (error) { return fail(error.message); }
  });

  server.tool("update_bot", "Update an existing owned bot. Supply both nodes and edges to replace the flowchart. Missing links to disconnected blocks are repaired where a valid free output port exists, then canvas coordinates are recalculated. Existing provider credentials and activation settings are preserved.", {
    botId: z.string().min(1).max(64),
    name: z.string().min(1).max(60).optional(),
    nodes: z.array(z.record(z.any())).min(1).max(150).optional(),
    edges: z.array(z.record(z.any())).max(1200).optional(),
  }, async ({ botId, name, nodes, edges }) => {
    try {
      const current = await store.get(botId);
      if (!owns(current, userId)) return fail("Bot not found.");
      if ((nodes && !edges) || (!nodes && edges)) return fail("Provide both nodes and edges when replacing the flowchart.");
      const nextNodes = nodes || current.nodes;
      let nextEdges = edges || current.edges;
      const plan = await getPlan();
      const entitlementError = checkEntitlements(nextNodes, plan);
      if (entitlementError) return fail(entitlementError);
      const error = validateFlow(nextNodes, nextEdges);
      if (error) return fail(error);
      // Repair missing links, then re-layout so MCP edits use the canvas properly.
      nextEdges = completeConnections(nextNodes, nextEdges);
      layoutFlow(nextNodes, nextEdges);
      const saved = await store.upsert({
        id: current.id, userId, name: name ? name.trim() : current.name,
        ...(nodes ? { nodes: nextNodes, edges: nextEdges } : {}),
      });
      return result({ ok: true, id: saved.id, name: saved.name, blocks: saved.nodes.length });
    } catch (error) { return fail(error.message); }
  });

  server.tool("simulate_bot", "Test a saved bot with FlowBot's deterministic engine. State is isolated per MCP user and bot; reset=true restarts the test. No real WhatsApp message is sent. Payment Gateway uses preview mode (/paid or /fail). Shopify List Products and Search Products read the synced product cache and return structured product cards; all other Shopify actions are blocked in simulation.", {
    botId: z.string().min(1).max(64),
    message: z.string().max(3500),
    reset: z.boolean().optional(),
  }, async ({ botId, message, reset }) => {
    try {
      const flow = await store.get(botId);
      if (!owns(flow, userId)) return fail("Bot not found.");
      const key = "mcp|" + userId + "|" + botId;
      if (reset) await store.deleteChatSession(key);
      const session = (await store.getChatSession(key)) || { state: null, vars: {} };
      const hooks = payments.previewHooks();
      hooks.simulator = true;
      hooks.shopifyAction = (config, vars) => simulatorShopifyAction(userId, config, vars);
      const replies = await handleMessage(flow, message, session, null, false, hooks);
      await store.saveChatSession(key, botId, session);
      return result({ replies: cleanReplies(replies), variables: session.vars || {} });
    } catch (error) { return fail(error.message); }
  });

  server.tool("list_shopify_stores", "List only Shopify stores connected to the authenticated FlowBot account, including product-cache readiness and last sync time. Read-only; never returns access tokens or secrets.", {}, async () => {
    try {
      const { rows } = await store.pool.query(
        `SELECT s.shop_domain, s.scopes, s.updated_at, c.synced_at,
          CASE WHEN c.products IS NULL THEN 0 ELSE jsonb_array_length(c.products) END AS cached_products
         FROM shopify_connections s
         LEFT JOIN shopify_product_cache c ON c.user_id=s.user_id AND c.shop_domain=s.shop_domain
         WHERE s.user_id=$1 ORDER BY s.updated_at DESC`,
        [String(userId)]
      );
      return result(rows.map((row) => ({
        shop: row.shop_domain, scopes: row.scopes || "", connectedAt: row.updated_at,
        productsSyncedAt: row.synced_at, cachedProductCount: Number(row.cached_products || 0),
        readyForSimulator: Number(row.cached_products || 0) > 0
      })));
    } catch (error) { return fail(error.message); }
  });

  server.tool("search_shopify_products", "Search the authenticated user's last-synced Shopify product cache. Use list_shopify_stores first to discover connected store domains. Read-only; never exposes Shopify credentials.", {
    shop: z.string().min(1).max(255),
    query: z.string().max(200).optional(),
    limit: z.number().int().min(1).max(50).optional()
  }, async ({ shop, query = "", limit = 20 }) => {
    try {
      let products = await cachedShopifyProducts(userId, shop);
      const term = String(query || "").trim().toLowerCase();
      if (term) products = products.filter((product) =>
        [product.title, product.description, product.handle, product.status].some((value) => String(value || "").toLowerCase().includes(term))
      );
      return result({ shop, count: products.length, products: products.slice(0, limit).map((product) => ({
        id: product.id, title: product.title, handle: product.handle, description: product.description,
        status: product.status, image: product.image || "",
        variants: (product.variants || []).slice(0, 20).map((variant) => ({
          id: variant.id, title: variant.title, sku: variant.sku, price: variant.price,
          inventoryQuantity: variant.inventoryQuantity
        }))
      })) });
    } catch (error) { return fail(error.message); }
  });


  function safeEmployeeData(value) {
    const sensitive = /(password|passcode|secret|token|api.?key|card.?number|cvv|otp|bank.?account)/i;
    if (Array.isArray(value)) return value.map(safeEmployeeData);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value)
        .filter(([key]) => !sensitive.test(key))
        .map(([key, nested]) => [key, safeEmployeeData(nested)]));
    }
    return value;
  }

  async function ownedEmployee(botId, nodeId) {
    const flow = await store.get(botId);
    if (!owns(flow, userId)) return { error: "Bot not found." };
    const node = (flow.nodes || []).find((item) => String(item.id) === String(nodeId) && employeeTypes.isAiEmployee(item.type));
    if (!node) return { error: "AI Employee block not found." };
    return { flow, node };
  }

  server.tool("list_ai_employees", "List AI Employee blocks in the authenticated user's bots.", {}, async () => {
    try {
      const { rows } = await store.pool.query("SELECT id,name,nodes FROM flows WHERE user_id=$1 ORDER BY updated_at DESC", [userId]);
      return result(rows.flatMap((flow) => (Array.isArray(flow.nodes) ? flow.nodes : []).filter((node) => employeeTypes.isAiEmployee(node.type)).map((node) => ({
        botId: flow.id, botName: flow.name, nodeId: node.id, type: node.type,
        schedulerEnabled: employeeTypes.schedulerAllowed(node), imageReading: node.config?.imageReading !== false,
        pdfReading: employeeTypes.isProEmployee(node.type) && node.config?.pdfReading !== false,
        captureEnabled: node.config?.captureEnabled !== false
      }))));
    } catch (error) { return fail(error.message); }
  });

  server.tool("get_ai_employee_workspace", "Read safe AI Employee configuration, learned fields, Learning Center questions and answers, Pro daily updates and Google Sheets connection status. Customer record contents are returned only by list_ai_employee_records.", {
    botId: z.string().min(1).max(64), nodeId: z.string().min(1).max(64)
  }, async ({ botId, nodeId }) => {
    try {
      const owned = await ownedEmployee(botId, nodeId);
      if (owned.error) return fail(owned.error);
      const { flow, node } = owned, config = node.config || {};
      const [settings, fields, questions, verifiedAnswers, updates, sheets] = await Promise.all([
        store.getAiEmployeeSettings(botId, nodeId), store.listAiEmployeeRecordFields(botId, nodeId, 40),
        store.listAiEmployeeLearningQuestions(botId, nodeId), store.listAiEmployeeVerifiedKnowledge(botId, nodeId),
        employeeTypes.isProEmployee(node.type) ? store.listAiEmployeeDailyUpdates(botId, nodeId, { liveOnly: false, limit: 30 }) : Promise.resolve([]),
        store.pool.query("SELECT email,updated_at FROM google_sheets_connections WHERE user_id=$1", [userId]).catch(() => ({ rows: [] }))
      ]);
      return result({
        bot: { id: flow.id, name: flow.name, active: !!flow.active },
        employee: { nodeId: node.id, type: node.type, greeting: config.greeting || "", businessInstructions: config.context || "",
          captureInstructions: config.captureInstructions || "", tone: config.tone || "friendly", captureEnabled: config.captureEnabled !== false,
          schedulerEnabled: employeeTypes.schedulerAllowed(node), imageReading: config.imageReading !== false,
          pdfReading: employeeTypes.isProEmployee(node.type) && config.pdfReading !== false },
        settings: { tone: settings.tone || "friendly", captureInstructions: settings.captureInstructions || "", enabled: settings.enabled !== false,
          bookingReminderMinutes: settings.bookingReminderMinutes || 0, learningFollowUpHours: settings.learningFollowUpHours ?? 24,
          learningOwnerAlerts: settings.learningOwnerAlerts !== false, ownerNumbersConfigured: Array.isArray(settings.learningOwnerNumbers) && settings.learningOwnerNumbers.length > 0 },
        recordFields: fields, openQuestions: questions, verifiedAnswers, dailyUpdates: updates,
        googleSheets: { connected: !!sheets.rows.length, account: sheets.rows[0]?.email || null, updatedAt: sheets.rows[0]?.updated_at || null },
        note: "Customer records are available through list_ai_employee_records. Owner phone numbers, OAuth tokens and provider credentials are not returned."
      });
    } catch (error) { return fail(error.message); }
  });

  server.tool("list_ai_employee_records", "Read customer memory records for one of the authenticated user's AI Employee blocks.", {
    botId: z.string().min(1).max(64), nodeId: z.string().min(1).max(64), limit: z.number().int().min(1).max(200).optional(), contact: z.string().max(200).optional()
  }, async ({ botId, nodeId, limit = 50, contact }) => {
    try {
      const owned = await ownedEmployee(botId, nodeId); if (owned.error) return fail(owned.error);
      const rows = await store.listAiEmployeeRecords(botId, nodeId, limit, contact || null);
      return result(rows.map((row) => ({ ...row, data: safeEmployeeData(row.data || {}) })));
    } catch (error) { return fail(error.message); }
  });

  server.tool("get_ai_employee_record_history", "Read change history for one customer record belonging to the authenticated user's AI Employee block.", {
    botId: z.string().min(1).max(64), nodeId: z.string().min(1).max(64), recordId: z.string().min(1).max(64)
  }, async ({ botId, nodeId, recordId }) => {
    try {
      const owned = await ownedEmployee(botId, nodeId); if (owned.error) return fail(owned.error);
      const rows = await store.getAiEmployeeRecordHistory(botId, nodeId, recordId);
      return result(rows.map((row) => ({ ...row, old_data: safeEmployeeData(row.old_data), new_data: safeEmployeeData(row.new_data) })));
    } catch (error) { return fail(error.message); }
  });

  server.tool("save_ai_employee_verified_answer", "Save an owner-verified question and answer in an AI Employee Learning Center. This does not send a customer message.", {
    botId: z.string().min(1).max(64), nodeId: z.string().min(1).max(64), question: z.string().min(1).max(1200), answer: z.string().min(1).max(6000)
  }, async ({ botId, nodeId, question, answer }) => {
    try { const owned = await ownedEmployee(botId, nodeId); if (owned.error) return fail(owned.error);
      return result(await store.addAiEmployeeVerifiedKnowledge(botId, nodeId, question, answer));
    } catch (error) { return fail(error.message); }
  });

  server.tool("update_ai_employee_verified_answer", "Edit an active verified answer in an AI Employee Learning Center.", {
    botId: z.string().min(1).max(64), nodeId: z.string().min(1).max(64), knowledgeId: z.string().min(1).max(64), answer: z.string().min(1).max(6000)
  }, async ({ botId, nodeId, knowledgeId, answer }) => {
    try { const owned = await ownedEmployee(botId, nodeId); if (owned.error) return fail(owned.error);
      return result(await store.updateAiEmployeeVerifiedKnowledge(botId, nodeId, knowledgeId, answer));
    } catch (error) { return fail(error.message); }
  });

  server.tool("retire_ai_employee_verified_answer", "Retire an active verified answer from an AI Employee Learning Center.", {
    botId: z.string().min(1).max(64), nodeId: z.string().min(1).max(64), knowledgeId: z.string().min(1).max(64)
  }, async ({ botId, nodeId, knowledgeId }) => {
    try { const owned = await ownedEmployee(botId, nodeId); if (owned.error) return fail(owned.error);
      return result({ retired: await store.retireAiEmployeeVerifiedKnowledge(botId, nodeId, knowledgeId) });
    } catch (error) { return fail(error.message); }
  });

  server.tool("add_ai_employee_daily_update", "Add an owner update for AI Employee Pro or AI Sales Employee. hours=0 pins it until manually deleted.", {
    botId: z.string().min(1).max(64), nodeId: z.string().min(1).max(64), body: z.string().min(1).max(600), hours: z.number().int().min(0).max(720).optional()
  }, async ({ botId, nodeId, body, hours = 24 }) => {
    try { const owned = await ownedEmployee(botId, nodeId); if (owned.error) return fail(owned.error);
      if (!employeeTypes.isProEmployee(owned.node.type)) return fail("Daily owner updates require AI Employee Pro or AI Sales Employee.");
      return result(await store.addAiEmployeeDailyUpdate(botId, nodeId, body, { source: "mcp", hours }));
    } catch (error) { return fail(error.message); }
  });

  server.tool("delete_ai_employee_daily_update", "Delete one owner-created daily update from AI Employee Pro or AI Sales Employee.", {
    botId: z.string().min(1).max(64), nodeId: z.string().min(1).max(64), updateId: z.string().min(1).max(64)
  }, async ({ botId, nodeId, updateId }) => {
    try { const owned = await ownedEmployee(botId, nodeId); if (owned.error) return fail(owned.error);
      if (!employeeTypes.isProEmployee(owned.node.type)) return fail("Daily owner updates require AI Employee Pro or AI Sales Employee.");
      return result({ deleted: await store.deleteAiEmployeeDailyUpdate(botId, nodeId, updateId) });
    } catch (error) { return fail(error.message); }
  });


  server.tool("list_ai_employee_bookings", "List AI Employee scheduler bookings across the authenticated user's bots for an inclusive date range. Dates must use YYYY-MM-DD.", {
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  }, async ({ from, to }) => {
    try {
      if (to < from) return fail("The end date must not be before the start date.");
      return result({ bookings: await store.listBookingsForOwner(userId, from, to), statuses: ["confirmed","completed","cancelled","no_show"] });
    } catch (error) { return fail(error.message); }
  });

  server.tool("update_ai_employee_booking_status", "Update the status of one booking owned by the authenticated FlowBot account. This changes the booking record; it does not send a customer notification.", {
    bookingId: z.string().min(1).max(64), status: z.enum(["confirmed","completed","cancelled","no_show"])
  }, async ({ bookingId, status }) => {
    try {
      const booking = await store.setBookingStatusForOwner(userId, bookingId, status);
      return booking ? result({ booking }) : fail("Booking not found in this FlowBot account.");
    } catch (error) { return fail(error.message); }
  });

  server.tool("google_sheets_action", "Use the authenticated user's connected Google Sheets account. Supports spreadsheet/sheet discovery, reads, writes, append, row search/update/delete, range clear and sheet add/delete/rename. For delete_sheet, delete_row, delete_rows or clear_range, confirmation must be exactly: I confirm this destructive Google Sheets change.", {
    action: z.record(z.any()), confirmation: z.string().optional()
  }, async ({ action, confirmation }) => {
    try {
      const name = String(action?.action || "").toLowerCase();
      const allowed = ["list_spreadsheets","list_sheets","read","read_range","write","write_range","append_rows","find_rows","update_rows","delete_rows","delete_row","clear_range","sort_range","expiring_soon","add_sheet","delete_sheet","rename_sheet"];
      if (!allowed.includes(name)) return fail("Unsupported Google Sheets action. Supported actions: " + allowed.join(", "));
      if (["delete_sheet","delete_row","delete_rows","clear_range"].includes(name) && confirmation !== "I confirm this destructive Google Sheets change")
        return fail("This action can delete or clear data. Ask the owner for explicit confirmation, then repeat with the exact confirmation phrase.");
      return result(await googleSheets.executeEmployeeAction(userId, action));
    } catch (error) { return fail(error.message); }
  });

  server.tool("list_custom_blocks", "List the authenticated user's saved Block Lab custom blocks.", {}, async () => {
    try { return result(await store.listBlocks(userId)); }
    catch (error) { return fail(error.message); }
  });

  // Documentation and schema discovery: clients should consult these before authoring flows.
  server.tool("get_flowbot_knowledge", "START HERE before creating or editing a bot. Returns the complete FlowBot documentation index, authoritative built-in block type catalog, supported custom step kinds, and workflow-generation rules. Follow up with search_flowbot_docs and get_flowbot_doc for relevant details.", {}, async () => {
    try {
      const catalog = knowledge.getBlockCatalog();
      return result({
        product: "FlowBot",
        documentation: knowledge.pages().map(({ slug, title, path, description }) => ({ slug, title, path, description })),
        ...catalog,
        integrations: knowledge.getIntegrationCatalog(),
        coreRules: [
          "A flow has exactly one welcome block; it is the entry point and cannot be an edge target.",
          "Use exact block type strings from builtInTypes; never invent aliases.",
          "Edges are {from, fromPort, to}; fromPort is zero-based.",
          "A single-output block uses port 0. Branching blocks use the documented port order.",
          "Every reachable branch must have an intentional next step, loop, handoff, or goodbye.",
          "AI Reply and custom AI steps use the exact provider/key behavior documented by their live block schema; never fabricate or embed secrets.",
          "AI Employee block types are ai_employee, ai_employee_sarvam, ai_employee_pro and ai_sales_employee; use their exact schemas from get_block_details.",
          "AI Employee uses business instructions, indexed PDF knowledge, customer memory and the account-connected Google Sheets workspace. AI Employee Pro and AI Sales add owner learning, daily updates, booking reminders and incoming invoice/document PDF reading.",
          "Google Sheets tools use the authenticated FlowBot account connection. Read actual headers and rows before mapping fields; avoid duplicate appends and never invent customer facts.",
          "Create and update operations save inactive drafts; they do not activate bots or send WhatsApp messages.",
          "After building, call validate_bot and simulate_bot for each meaningful branch."
        ]
      });
    } catch (error) { return fail(error.message); }
  });

  server.tool("search_flowbot_docs", "Search all built-in FlowBot documentation pages. Use this to answer feature questions and retrieve setup, limits, provider behavior, variables, APIs, testing, and block details. Returns matching excerpts with documentation paths.", {
    query: z.string().min(2).max(300),
    limit: z.number().int().min(1).max(10).optional()
  }, async ({ query, limit = 5 }) => {
    try {
      const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
      const matches = knowledge.pages().map((page) => {
        const lower = page.text.toLowerCase();
        const score = terms.reduce((n, term) => n + (lower.split(term).length - 1), 0);
        const first = terms.map((term) => lower.indexOf(term)).filter((i) => i >= 0).sort((a,b) => a-b)[0] ?? 0;
        return { ...page, score, excerpt: page.text.slice(Math.max(0, first - 350), Math.min(page.text.length, first + 1800)) };
      }).filter((page) => page.score > 0).sort((a,b) => b.score - a.score).slice(0, limit);
      return result(matches.map(({ slug, title, path, description, score, excerpt }) => ({ slug, title, path, description, score, excerpt })));
    } catch (error) { return fail(error.message); }
  });

  server.tool("get_flowbot_doc", "Fetch one complete FlowBot documentation page by slug. Use the empty slug for the overview. The block reference page slug is 'blocks'.", {
    slug: z.string().max(100)
  }, async ({ slug }) => {
    try {
      const page = knowledge.pages().find((item) => item.slug === slug);
      if (!page) return fail("Documentation page not found. Call get_flowbot_knowledge to list valid slugs.");
      return result({ ...page, source: "backend/docs.js" });
    } catch (error) { return fail(error.message); }
  });

  server.tool("list_blocks", "List every built-in FlowBot block with exact type, description, config fields and output count. Always use exact returned type strings.", {}, async () => result(blockCatalog.listBlocks()));

  server.tool("search_blocks", "Search all built-in FlowBot blocks by name, capability, description or config field.", { query: z.string().max(200) }, async ({ query }) => result(blockCatalog.searchBlocks(query)));

  server.tool("get_block_details", "Get the exact configuration schema, behavior and output-port rules for a FlowBot block.", { type: z.string().min(1).max(100) }, async ({ type }) => { const block = blockCatalog.getBlock(type); return block ? result(block) : fail("Unknown block type. Call list_blocks for all supported types."); });

  server.tool("get_block_reference", "Return FlowBot's current built-in block type catalog, custom step kinds, AI Builder config catalog, and complete block-reference documentation. Call before generating or editing workflows; do not guess config fields or output ports.", {}, async () => {
    try {
      const page = knowledge.pages().find((item) => item.slug === "blocks");
      return result({ ...knowledge.getBlockCatalog(), blockReference: page, sourceFiles: ["backend/assistant.js", "backend/docs.js"] });
    } catch (error) { return fail(error.message); }
  });

  server.tool("get_integration_reference", "Return current setup, workflow blocks, simulator behavior and limitations for one FlowBot integration. Call before designing an integration workflow.", {
    integration: z.string().min(1).max(80)
  }, async ({ integration }) => {
    const item = knowledge.getIntegrationCatalog().find((entry) => entry.id === integration.toLowerCase());
    return item ? result(item) : fail("Unknown integration. Call get_flowbot_knowledge for available integration IDs.");
  });

  server.tool("get_workflow_rules", "Return mandatory FlowBot workflow construction, safety, validation, and simulation rules for reliable chatbot generation.", {}, async () => result({
    limits: { blocksPerBot: 150, edgesPerBot: 1200, customStepsPerBlock: 30 },
    structure: { node: { required: ["id", "type"], optional: ["config"], configMustBeObject: true }, edge: { required: ["from", "to"], portField: "fromPort", portIndexing: "zero-based" } },
    invariants: [
      "Exactly one welcome block is required.",
      "Welcome cannot be an edge target.",
      "Block IDs must be unique.",
      "No self-connections.",
      "Every edge must reference existing node IDs.",
      "Use only block types returned by get_block_reference.",
      "For menu-like blocks, create one outgoing edge for each configured option in option order.",
      "For two-output blocks, port 0 is the success/true/found/open branch and port 1 is error/false/not-found/closed as documented.",
      "Goodbye ends the conversation; do not connect blocks after it.",
      "Do not leave intended branches dangling. Add a clear fallback or route to a menu/handoff.",
      "Keep AI keys empty in generated configs and tell the owner where to configure their own key.",
      "payment_gateway: port 0 = paid, port 1 = failed/expired/cancelled; wire BOTH. Its config holds only amount/currency/messages — gateway keys and the webhook secret are saved by the owner in the builder's Payment settings for that bot (Razorpay or Stripe, their own account). Never put gateway keys in a block config. To test it with simulate_bot, send /paid or /fail at the payment link.",
      "Never claim a draft is live; create_bot and update_bot do not activate it.",
      "Shopify action blocks require the exact connected .myshopify.com domain in config.shop and a store connected to this FlowBot account.",
      "Shopify action blocks have port 0=success and port 1=error; Shopify Trigger has one continuation output.",
      "MCP Simulator List Products and Search Products use the last synced Shopify product cache. Sync in FlowBot Integrations first; all other Shopify actions are blocked in simulation.",
      "Shopify write actions can mutate a merchant store when an activated live flow runs; never use live writes as a test.",
      "Native Store Catalog and Cart are separate from Shopify Admin sync and are not automatically populated from Shopify.",
      "Store Catalog capacity is plan-based (Free 3 products per block; Starter and Scale 100) and shares one cart across catalog blocks. Order & Billing has priceShown and priceUsed and supports up to 100 items per list.",
      "AI Shopping Assistant reads configured products across all Store Catalog blocks, uses FlowBot-managed Sarvam, has no global three-product recommendation cap, and adds selected products to the shared customer cart; each Store Catalog block still holds at most 3 products. Product cards render image, name/price, description, specifications and an individual Add to Cart action in order. Finish shopping routes directly to Cart. It does not check live inventory or invent products/prices.",
      "AI Takeover is optional AI-controlled navigation; read its live block schema and keep sensitive actions disabled by default.",
      "AI Employee and AI Sales Employee can read and write the owner-connected Google Sheets using actual spreadsheet schemas. MCP Google Sheets actions are account-scoped; delete/clear actions require the explicit confirmation phrase."
    ],
    recommendedProcess: [
      "Call get_flowbot_knowledge and get_block_reference.",
      "Search relevant feature docs with search_flowbot_docs and fetch full pages with get_flowbot_doc.",
      "Inspect existing patterns with get_bot when editing an existing bot.",
      "Generate a complete nodes-and-edges graph using exact type names and port indices.",
      "Check reachability, branch coverage, unique IDs, and config completeness before saving.",
      "Call create_bot or update_bot only after the graph is internally checked.",
      "Call simulate_bot with reset=true for the first message, then test each menu choice, invalid input, fallback, and terminal path.",
      "For Shopify workflows, call list_shopify_stores, verify cached products are available, sync from FlowBot Integrations if needed, then simulate List/Search Products and validate both output branches."
    ]
  }));


  server.tool("validate_bot", "Validate a proposed or saved FlowBot graph before saving. Checks structure, exact known block types, port ranges, duplicate port wires, reachability, and unconnected output branches. This does not activate or mutate the bot.", {
    nodes: z.array(z.record(z.any())).min(1).max(150),
    edges: z.array(z.record(z.any())).max(1200)
  }, async ({ nodes, edges }) => {
    try {
      const errors = [];
      const warnings = [];
      const structural = validateFlow(nodes, edges);
      if (structural) errors.push(structural);
      const allowed = blockCatalog.BLOCKS.map((block) => block[0]);
      const byId = new Map(nodes.map((node) => [node.id, node]));
      for (const node of nodes) {
        if (!allowed.includes(node.type)) errors.push("Unknown block type '" + node.type + "' on " + node.id + ".");
      }
      const outputCount = (node) => blockCatalog.outputCount(node.type, node.config || {}) ?? 0;
      const used = new Set();
      const adjacency = new Map(nodes.map((node) => [node.id, []]));
      for (const edge of edges) {
        if (!edge || !byId.has(edge.from) || !byId.has(edge.to)) continue;
        if (!Number.isInteger(edge.fromPort) || edge.fromPort < 0) {
          errors.push("Connection from " + edge.from + " must have a non-negative integer fromPort.");
          continue;
        }
        const source = byId.get(edge.from);
        const count = outputCount(source);
        if (edge.fromPort >= count) errors.push("Connection from " + edge.from + " uses port " + edge.fromPort + " but block " + source.type + " has " + count + " output port(s).");
        const key = edge.from + "|" + edge.fromPort;
        if (used.has(key)) errors.push("Output port " + edge.fromPort + " on " + edge.from + " has more than one connection.");
        used.add(key);
        adjacency.get(edge.from).push(edge.to);
      }
      const welcome = nodes.find((node) => node.type === "welcome");
      const reachable = new Set();
      if (welcome) {
        const queue = [welcome.id];
        while (queue.length) {
          const id = queue.shift();
          if (reachable.has(id)) continue;
          reachable.add(id);
          for (const next of adjacency.get(id) || []) if (!reachable.has(next)) queue.push(next);
        }
      }
      for (const node of nodes) {
        if (!reachable.has(node.id)) warnings.push("Block " + node.id + " (" + node.type + ") is unreachable from Welcome.");
        const count = outputCount(node);
        for (let port = 0; port < count; port++) {
          if (!used.has(node.id + "|" + port)) warnings.push("Output port " + port + " on " + node.id + " (" + node.type + ") is not connected.");
        }
      }
      return result({ valid: errors.length === 0, errors, warnings, reachableBlocks: reachable.size, totalBlocks: nodes.length, checkedConnections: edges.length, note: "Warnings require design judgment; an intentionally terminal or optional branch may be left unconnected. Simulation is still required to test actual runtime behavior." });
    } catch (error) { return fail(error.message); }
  });

  return server;
}

router.use(requireMcpToken);
router.all("/", async (req, res) => {
  const server = buildServer(req.mcpUserId);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("FlowBot MCP request failed:", error);
    if (!res.headersSent) res.status(500).json({ error: "MCP request failed" });
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
});

module.exports = { router, tokenRouter };
