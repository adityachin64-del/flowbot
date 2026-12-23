// Per-FlowBot-user Google Sheets OAuth and workflow actions.
const crypto = require("crypto");
const store = require("./store");
const expiry = require("./expiry-watch");

const SCOPE = "https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.metadata.readonly";
function settings() {
  const clientId = process.env.GOOGLE_SHEETS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_SHEETS_CLIENT_SECRET;
  const rawKey = String(process.env.GOOGLE_SHEETS_TOKEN_ENCRYPTION_KEY || "");
  if (!clientId || !clientSecret || !rawKey) throw new Error("Google Sheets is not configured yet. Please contact FlowBot support.");
  const key = /^[a-f0-9]{64}$/i.test(rawKey) ? Buffer.from(rawKey, "hex") : Buffer.from(rawKey, "base64");
  if (key.length !== 32) throw new Error("GOOGLE_SHEETS_TOKEN_ENCRYPTION_KEY must be 32 bytes (64 hex characters or base64).");
  return { clientId, clientSecret, key, redirectUri: process.env.GOOGLE_SHEETS_REDIRECT_URI || `${process.env.PUBLIC_BACKEND_URL || ""}/api/integrations/google-sheets/callback` };
}
function encrypt(value, key) {
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(".");
}
function decrypt(value, key) {
  const [iv, tag, data] = String(value || "").split(".");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}
function signedState(userId, secret) {
  const payload = Buffer.from(JSON.stringify({ userId: String(userId), exp: Date.now() + 10 * 60 * 1000, nonce: crypto.randomBytes(16).toString("hex") })).toString("base64url");
  return payload + "." + crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}
function readState(value, secret) {
  const [payload, signature] = String(value || "").split(".");
  if (!payload || !signature) return null;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(signature), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const data = JSON.parse(Buffer.from(payload, "base64url").toString()); return data.exp > Date.now() ? data : null; } catch { return null; }
}
async function begin(req, res) {
  try {
    const cfg = settings(), url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", cfg.clientId);
    url.searchParams.set("redirect_uri", cfg.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", SCOPE + " https://www.googleapis.com/auth/userinfo.email");
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("state", signedState(req.user.id, cfg.clientSecret));
    res.json({ url: url.toString() });
  } catch (error) { res.status(503).json({ error: error.message }); }
}
async function callback(req, res) {
  const appUrl = process.env.APP_URL || process.env.PUBLIC_BACKEND_URL || "";
  try {
    const cfg = settings(), state = readState(req.query.state, cfg.clientSecret);
    if (!state || !req.query.code) return res.status(400).send("Google authorization could not be verified. Please reconnect from FlowBot.");
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code: String(req.query.code), client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: "authorization_code" }),
    });
    const tokens = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokens.refresh_token) return res.status(502).send("Google did not return offline access. Please reconnect and approve access.");
    const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: "Bearer " + tokens.access_token } });
    const profile = await profileResponse.json().catch(() => ({}));
    await store.pool.query(`INSERT INTO google_sheets_connections (user_id,email,refresh_token_enc,scopes,updated_at)
      VALUES ($1,$2,$3,$4,now()) ON CONFLICT (user_id) DO UPDATE SET email=$2,refresh_token_enc=$3,scopes=$4,updated_at=now()`,
      [state.userId, String(profile.email || ""), encrypt(tokens.refresh_token, cfg.key), String(tokens.scope || SCOPE)]);
    res.redirect(302, appUrl + "/app?googleSheets=connected");
  } catch (error) { console.error("Google Sheets OAuth callback failed:", error.message); res.status(500).send("Unable to finish Google Sheets connection. Please try again."); }
}
async function status(req, res) {
  const { rows } = await store.pool.query("SELECT email,updated_at FROM google_sheets_connections WHERE user_id=$1", [String(req.user.id)]);
  res.json({ connected: rows.length > 0, account: rows[0]?.email || null });
}
async function disconnect(req, res) {
  await store.pool.query("DELETE FROM google_sheets_connections WHERE user_id=$1", [String(req.user.id)]);
  res.json({ ok: true });
}
async function getAccessToken(userId) {
  const cfg = settings();
  const { rows } = await store.pool.query("SELECT refresh_token_enc FROM google_sheets_connections WHERE user_id=$1", [String(userId)]);
  if (!rows.length) {
    // Tagged, because an owner who never connected Google is not a failed operation a
    // customer should ever hear about -- the planner is told to reach for a sheet on any
    // order or booking fact, so without the tag every such turn told the customer to go
    // and fix the shop's integrations.
    const notConnected = new Error("Connect your Google account in FlowBot Integrations first.");
    notConnected.code = "SHEETS_NOT_CONNECTED";
    throw notConnected;
  }
  const refreshToken = decrypt(rows[0].refresh_token_enc, cfg.key);
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error("Google authorization expired. Disconnect and reconnect your Google account.");
  return data.access_token;
}
function spreadsheetId(value) {
  const raw = String(value || "").trim();
  const match = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  const id = match ? match[1] : raw;
  if (!/^[a-zA-Z0-9_-]{20,}$/.test(id)) throw new Error("Enter a valid Google Sheets URL or spreadsheet ID.");
  return id;
}
function interpolate(value, vars) {
  return String(value ?? "").replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (_, key) => String(vars[key] ?? ""));
}
async function sheetsRequest(token, path, options = {}) {
  const response = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + path, { ...options, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || "Google Sheets request failed (" + response.status + ").");
  return data;
}
async function runAction(userId, config, vars = {}) {
  const token = await getAccessToken(userId), id = spreadsheetId(interpolate(config.spreadsheetUrl || config.spreadsheetId, vars));
  const tab = interpolate(config.sheetName || "Sheet1", vars).replace(/'/g, "''");
  const range = "'" + tab + "'!A:Z", action = config.action || "append_row";
  const values = config.fields ? JSON.parse(interpolate(config.fields, vars)) : {};
  if (!values || Array.isArray(values) || typeof values !== "object") throw new Error("Fields must be a JSON object mapping column headers to values.");
  if (action === "append_row") {
    if (!Object.keys(values).length) throw new Error("Add at least one column in Fields.");
    const headerData = await sheetsRequest(token, encodeURIComponent(id) + "/values/" + encodeURIComponent("'" + tab + "'!1:1"));
    const columns = (headerData.values?.[0] || []).map((v) => String(v));
    if (!columns.length) throw new Error("Add column headers in the first row of your Google Sheet.");
    const unknown = Object.keys(values).filter((key) => !columns.includes(key));
    if (unknown.length) throw new Error("These fields are not sheet columns: " + unknown.join(", "));
    const row = columns.map((key) => values[key] ?? "");
    return sheetsRequest(token, encodeURIComponent(id) + "/values/" + encodeURIComponent("'" + tab + "'!A:Z") + ":append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS", { method: "POST", body: JSON.stringify({ values: [row] }) });
  }
  const data = await sheetsRequest(token, encodeURIComponent(id) + "/values/" + encodeURIComponent(range));
  const rows = data.values || [], columns = (rows[0] || []).map((v) => String(v));
  const matchColumn = interpolate(config.matchColumn || "", vars), matchValue = interpolate(config.matchValue || "", vars);
  const colIndex = columns.indexOf(matchColumn);
  if (action !== "get_rows" && colIndex < 0) throw new Error("Match column was not found in the first row of your sheet.");
  if (action === "get_rows") return { rows: rows.slice(1).map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? ""]))) };
  const index = rows.findIndex((r, i) => i > 0 && String(r[colIndex] ?? "") === matchValue);
  if (index < 0) return { found: false, rows: [] };
  const rowNumber = index + 1;
  if (action === "find_row") return { found: true, rowNumber, row: Object.fromEntries(columns.map((c, i) => [c, rows[index][i] ?? ""])) };
  if (action === "update_row") {
    const next = [...(rows[index] || [])];
    for (const [key, value] of Object.entries(values)) { const column = columns.indexOf(key); if (column >= 0) next[column] = value; }
    return sheetsRequest(token, encodeURIComponent(id) + "/values/" + encodeURIComponent("'" + tab + "'!A" + rowNumber + ":Z" + rowNumber) + "?valueInputOption=USER_ENTERED", { method: "PUT", body: JSON.stringify({ values: [next] }) });
  }
  throw new Error("Choose Add Row, Find Row, Update Row, or Get Rows.");
}

function findSpreadsheetReferences(...sources) {
  const found = new Set();
  const visit = (value, depth = 0) => {
    if (depth > 8 || value == null) return;
    if (typeof value === "string") {
      const matches = value.match(/https?:\/\/docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9_-]+(?:\/[^\s<>"']*)?/g) || [];
      for (const raw of matches) {
        const clean = raw.replace(/[),.;!?}\]]+$/, "");
        try {
          const id = spreadsheetId(clean);
          found.add("https://docs.google.com/spreadsheets/d/" + id + "/edit");
        } catch {}
      }
      return;
    }
    if (Array.isArray(value)) { for (const item of value) visit(item, depth + 1); return; }
    if (typeof value === "object") for (const item of Object.values(value)) visit(item, depth + 1);
  };
  for (const source of sources) visit(source);
  return [...found].slice(0, 8);
}

const INSPECT_DISCOVERY_LIMIT = 20;

async function inspectEmployeeSheets(userId, action = {}) {
  const token = await getAccessToken(userId);
  let files = [];
  const suppliedUrls = Array.isArray(action.spreadsheetUrls) ? action.spreadsheetUrls : [];
  const directValues = [...suppliedUrls, action.spreadsheetId, action.spreadsheetUrl].filter(Boolean);
  if (directValues.length) {
    const ids = [...new Set(directValues.map(spreadsheetId))].slice(0, 8);
    files = await Promise.all(ids.map(async (id) => {
      const meta = await sheetsRequest(token, encodeURIComponent(id) + "?includeGridData=false");
      return { id, name: meta.properties?.title || "Selected spreadsheet", webViewLink: "https://docs.google.com/spreadsheets/d/" + id + "/edit", sheets: meta.sheets || [] };
    }));
  } else {
    // Discovery fallback for an owner who has not put a sheet link in the Flow
    // description or the business PDF. It stays deliberately shallow: every file
    // returned here costs a metadata call plus a header read per worksheet below,
    // so paginating an entire Drive could spend a minute of a 60s request before
    // the planner sees anything. The most recently touched sheets are the ones an
    // owner means; the rest are reachable through an explicit list_spreadsheets.
    const page = new URLSearchParams({ q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false", pageSize: String(INSPECT_DISCOVERY_LIMIT), orderBy: "modifiedTime desc", fields: "files(id,name,webViewLink,modifiedTime)" });
    const response = await fetch("https://www.googleapis.com/drive/v3/files?" + page.toString(), { headers: { Authorization: "Bearer " + token } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error?.message || "Unable to inspect Google spreadsheets.");
    files.push(...(data.files || []).slice(0, INSPECT_DISCOVERY_LIMIT));
  }
  const inspected = [];
  for (const file of files) {
    const meta = file.sheets ? file : await sheetsRequest(token, encodeURIComponent(file.id) + "?includeGridData=false");
    const tabs = await Promise.all((meta.sheets || []).map(async (item) => {
      const title = item.properties?.title;
      if (!title) return null;
      const range = "'" + title.replace(/'/g, "''") + "'!1:5";
      const values = await sheetsRequest(token, encodeURIComponent(file.id) + "/values/" + encodeURIComponent(range)).catch(() => ({}));
      return { name: title, headers: values.values?.[0] || [], sampleRows: (values.values || []).slice(1, 5) };
    }));
    inspected.push({ id: file.id, name: file.name || meta.properties?.title, url: file.webViewLink || "https://docs.google.com/spreadsheets/d/" + file.id + "/edit", sheets: tabs.filter(Boolean) });
  }
  return { spreadsheets: inspected };
}

// Which key the row data arrives under is not settled either. "values" is this
// path's name for it and "fields" is what the Sheets flow blocks call it, but a
// planner describing a booking reaches just as readily for "row" or "record".
// The names below all mean the same thing: here is the data to write.
const APPEND_PAYLOAD_KEYS = ["values", "fields", "row", "rows", "record", "records", "data", "entries", "items"];
const appendPayloadFrom = (action) => {
  for (const key of APPEND_PAYLOAD_KEYS) if (action?.[key] != null) return action[key];
  return undefined;
};

/**
 * Where the match column sits, or what to do when it is nowhere.
 *
 * Headers are compared trimmed as well as lowercased: a planner rarely
 * reproduces a header's exact casing, and a stray space typed into the sheet
 * should not decide whether a customer's booking can be found.
 *
 * A lookup that cannot match still has an answer -- nothing matched. find_rows is
 * how the planner checks for an existing booking before appending one, so
 * throwing there protected nothing and blocked the booking outright. Updates and
 * deletions keep the hard refusal: changing rows you were unable to identify is
 * not something to guess at.
 */
function matchColumnOutcome(headers, matchColumn, name) {
  const columns = (headers || []).map((header) => String(header));
  const wanted = String(matchColumn ?? "").toLowerCase().trim();
  const index = wanted ? columns.findIndex((column) => column.toLowerCase().trim() === wanted) : -1;
  if (index >= 0) return { index };
  if (name === "find_rows") {
    return { result: { matches: [], count: 0, unmatchedColumn: String(matchColumn ?? ""), availableColumns: columns } };
  }
  throw new Error("Match column " + JSON.stringify(String(matchColumn ?? "")) + " is not one of this sheet's columns: " + columns.join(", ") + ".");
}

const isHeaderMapping = (value) => !!value && typeof value === "object" && !Array.isArray(value);

/**
 * Rows to append, from whatever shape the caller supplied.
 *
 * This path wanted rows of cells while the Sheets flow blocks next door take a
 * mapping of column header to value, and reject arrays outright. The two shapes
 * are exact opposites, and a planner sees the blocks' shape in the owner's own
 * flow configuration, so it produces the mapping and the append refused it.
 *
 * Returns null when a mapping was given and the real headers are needed to order
 * it, so the caller can fetch them only in that case.
 */
function appendRowsFrom(values, columns) {
  let rows = values;
  if (isHeaderMapping(rows)) rows = [rows];
  // A single flat row of scalars is a row, not a list of rows.
  if (Array.isArray(rows) && rows.length && rows.every((cell) => !isHeaderMapping(cell) && !Array.isArray(cell))) rows = [rows];
  if (Array.isArray(rows) && rows.length && rows.every(isHeaderMapping)) {
    if (rows.every((mapping) => !Object.keys(mapping).length)) throw new Error("Provide rows to append.");
    if (!columns) return null;
    if (!columns.length) throw new Error("Add column headers in the first row of your Google Sheet.");
    const ordered = rows.map((mapping) => {
      // Header matching is case-insensitive, as it already is for find_rows and
      // update_rows; a planner rarely reproduces a header's exact casing.
      const byKey = new Map(Object.entries(mapping).map(([key, value]) => [String(key).toLowerCase().trim(), value]));
      return columns.map((column) => byKey.get(String(column).toLowerCase().trim()) ?? "");
    });
    // A mapping whose keys match no header orders into a row of blanks. Appending
    // that would quietly add an empty line to the owner's sheet and report success,
    // which is worse than refusing: the customer is told their booking is recorded.
    if (ordered.every((row) => row.every((cell) => String(cell ?? "").trim() === ""))) {
      throw new Error("None of the provided fields match this sheet's columns.");
    }
    return ordered;
  }
  if (!Array.isArray(rows) || !rows.length || !rows.every(Array.isArray)) throw new Error("Provide rows to append.");
  return rows;
}

async function executeEmployeeAction(userId, action = {}) {
  const token = await getAccessToken(userId);
  const name = String(action.action || "").toLowerCase();
  if (name === "list_spreadsheets") {
    const spreadsheets = [];
    let pageToken = "";
    do {
      const params = new URLSearchParams({ q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false", pageSize: "100", orderBy: "modifiedTime desc", fields: "files(id,name,modifiedTime,webViewLink),nextPageToken" });
      if (pageToken) params.set("pageToken", pageToken);
      const response = await fetch("https://www.googleapis.com/drive/v3/files?" + params.toString(), { headers: { Authorization: "Bearer " + token } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.message || "Unable to list Google spreadsheets.");
      spreadsheets.push(...(data.files || []));
      pageToken = data.nextPageToken || "";
    } while (pageToken);
    return { spreadsheets, total: spreadsheets.length };
  }
  const id = spreadsheetId(action.spreadsheetId || action.spreadsheetUrl);
  const tab = String(action.sheetName || "Sheet1");
  const quoted = "'" + tab.replace(/\x27/g, "''") + "'";
  const meta = await sheetsRequest(token, encodeURIComponent(id) + "?includeGridData=false");
  const sheet = (meta.sheets || []).find((item) => item.properties?.title === tab);
  const sheetId = sheet?.properties?.sheetId;
  const batch = (requests) => sheetsRequest(token, encodeURIComponent(id) + ":batchUpdate", { method: "POST", body: JSON.stringify({ requests }) });
  const range = action.range || quoted + "!A:ZZ";
  const read = async () => sheetsRequest(token, encodeURIComponent(id) + "/values/" + encodeURIComponent(range));
  if (name === "list_sheets") return { sheets: (meta.sheets || []).map((x) => x.properties) };
  if (!sheet && name !== "add_sheet") throw new Error("Worksheet not found: " + tab);
  if (name === "read" || name === "read_range") { const d = await read(); return { range: d.range, values: d.values || [] }; }
  if (name === "write" || name === "write_range") {
    if (!Array.isArray(action.values)) throw new Error("Values must be a two-dimensional array.");
    return sheetsRequest(token, encodeURIComponent(id) + "/values/" + encodeURIComponent(action.range || quoted + "!A1") + "?valueInputOption=USER_ENTERED", { method: "PUT", body: JSON.stringify({ values: action.values }) });
  }
  if (name === "append_rows") {
    const supplied = appendPayloadFrom(action);
    let rows = appendRowsFrom(supplied, null);
    if (rows === null) {
      const headerData = await sheetsRequest(token, encodeURIComponent(id) + "/values/" + encodeURIComponent("'" + tab + "'!1:1"));
      rows = appendRowsFrom(supplied, (headerData.values?.[0] || []).map((value) => String(value)));
    }
    return sheetsRequest(token, encodeURIComponent(id) + "/values/" + encodeURIComponent(range) + ":append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS", { method: "POST", body: JSON.stringify({ values: rows }) });
  }
  if (name === "clear_range") return sheetsRequest(token, encodeURIComponent(id) + "/values/" + encodeURIComponent(action.range || range) + ":clear", { method: "POST", body: "{}" });
  if (name === "add_sheet") {
    if (!action.newSheetName) throw new Error("Provide a worksheet name.");
    return batch([{ addSheet: { properties: { title: String(action.newSheetName) } } }]);
  }
  if (name === "delete_row") {
    const rowNumber = Number(action.rowNumber);
    if (!Number.isInteger(rowNumber) || rowNumber < 2) throw new Error("Provide a valid data row number (2 or greater).");
    return batch([{ deleteDimension: { range: { sheetId, dimension: "ROWS", startIndex: rowNumber - 1, endIndex: rowNumber } } }]);
  }
  if (name === "delete_sheet") return batch([{ deleteSheet: { sheetId } }]);
  if (name === "rename_sheet") {
    if (!action.newSheetName) throw new Error("Provide the new worksheet name.");
    return batch([{ updateSheetProperties: { properties: { sheetId, title: String(action.newSheetName) }, fields: "title" } }]);
  }
  // Date arithmetic over a column, done once and exactly, because an employee
  // eyeballing five hundred expiry dates will get one wrong and the one it gets
  // wrong is a box of medicine. The employee decides what to say about the answer;
  // it does not have to work out what day it is.
  if (name === "expiring_soon") {
    const d = await read();
    const found = expiry.dueRows(d.values, {
      dateColumn: action.dateColumn, nameColumn: action.nameColumn,
      daysAhead: Number(action.daysAhead) || 30,
      today: action.today || new Date().toISOString().slice(0, 10),
    });
    if (found.error === "no_date_column") {
      throw new Error("No column named " + JSON.stringify(String(action.dateColumn || "")) +
        ". The sheet has: " + (found.headers || []).join(", "));
    }
    return { due: found.due, unreadable: found.unreadable, checked: Math.max(0, (d.values || []).length - 1) };
  }

  // Keep a register in order. A soonest-first expiry list is the whole point of an
  // expiry sheet, and re-sorting it in the sheet beats asking every reader to sort
  // it in their head. The header row stays put.
  if (name === "sort_range") {
    const d = await sheetsRequest(token, encodeURIComponent(id) + "/values/" + encodeURIComponent(quoted + "!1:1"));
    const headers = (d.values?.[0] || []).map((value) => String(value));
    if (!headers.length) throw new Error("Add column headers in the first row before sorting.");
    const wanted = String(action.sortColumn ?? action.matchColumn ?? "").trim();
    const column = headers.findIndex((h) => h.toLowerCase() === wanted.toLowerCase());
    if (column < 0) throw new Error("Unknown column: " + (wanted || "(none given)"));
    const descending = action.descending === true || String(action.sortOrder || "").toLowerCase() === "descending";
    await batch([{ sortRange: {
      range: { sheetId, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: headers.length },
      sortSpecs: [{ dimensionIndex: column, sortOrder: descending ? "DESCENDING" : "ASCENDING" }],
    } }]);
    return { sorted: headers[column], order: descending ? "descending" : "ascending" };
  }
  if (["find_rows", "update_rows", "delete_rows"].includes(name)) {
    const d = await read(), rows = d.values || [], headers = rows[0] || [];
    const outcome = matchColumnOutcome(headers, action.matchColumn, name);
    if (outcome.result) return outcome.result;
    const col = outcome.index;
    const matches = [];
    for (let i = 1; i < rows.length; i++) {
      const actual = String(rows[i]?.[col] ?? ""), expected = String(action.matchValue ?? "");
      const ok = action.matchMode === "contains" ? actual.toLowerCase().includes(expected.toLowerCase()) : actual === expected;
      if (ok) matches.push({ index: i, rowNumber: i + 1, row: rows[i] });
    }
    if (name === "find_rows") return { matches: matches.map((m) => ({ rowNumber: m.rowNumber, row: Object.fromEntries(headers.map((h, i) => [h, m.row[i] ?? ""])) })), count: matches.length };
    if (!matches.length) return { changed: 0 };
    if (name === "update_rows") {
      if (!action.values || typeof action.values !== "object" || Array.isArray(action.values)) throw new Error("Provide column values to update.");
      for (const m of matches) {
        const next = [...m.row];
        for (const [key, value] of Object.entries(action.values)) {
          const i = headers.findIndex((h) => String(h).toLowerCase() === key.toLowerCase());
          if (i < 0) throw new Error("Unknown column: " + key);
          next[i] = value;
        }
        await sheetsRequest(token, encodeURIComponent(id) + "/values/" + encodeURIComponent(quoted + "!A" + m.rowNumber + ":ZZ" + m.rowNumber) + "?valueInputOption=USER_ENTERED", { method: "PUT", body: JSON.stringify({ values: [next] }) });
      }
      return { changed: matches.length };
    }
    await batch(matches.reverse().map((m) => ({ deleteDimension: { range: { sheetId, dimension: "ROWS", startIndex: m.index, endIndex: m.index + 1 } } })));
    return { changed: matches.length };
  }
  throw new Error("Unsupported Google Sheets action: " + name);
}

module.exports = { begin, callback, status, disconnect, runAction, executeEmployeeAction, inspectEmployeeSheets, findSpreadsheetReferences, appendRowsFrom, matchColumnOutcome, appendPayloadFrom };
