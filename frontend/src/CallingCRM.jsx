import React from "react";
import { api } from "./api.js";

// ============================================================
// Calling CRM — the dialling list.
//
// The Call control is a real <a href="tel:…">, so the browser hands the number to
// whatever dialler the machine has, exactly as tapping a number on a web page does.
// Nothing on the web reports whether a call was picked up, so the row then asks:
// Picked up, or No answer. "No answer" sends the missed-call WhatsApp immediately,
// and a row left unmarked is read the same way by the server once the owner's wait
// runs out — so a list dialled straight through still follows itself up.
// ============================================================

const STATUS_LABELS = {
  new: "Not called yet",
  answered: "Picked up",
  no_answer: "No answer",
  callback: "Call back",
  not_interested: "Not interested",
  wrong_number: "Wrong number",
  won: "Converted",
};
const STATUS_TONES = {
  new: ["#eef2f0", "#5d6d63"],
  answered: ["#e6f6ec", "#18703f"],
  no_answer: ["#fdf1e3", "#9a5a12"],
  callback: ["#eaf1fd", "#1d4f9c"],
  not_interested: ["#f3f1f4", "#6a5f70"],
  wrong_number: ["#fdeeec", "#a63227"],
  won: ["#e3f5ff", "#0f5f85"],
};

const card = { background: "#fff", border: "1px solid #e5ebe6", borderRadius: 14, padding: 18 };
const field = {
  width: "100%", boxSizing: "border-box", border: "1px solid #dce5df", borderRadius: 9,
  padding: "10px 12px", font: "12px/1.5 inherit", color: "#24382b", background: "#fff",
};
const prettyPhone = (digits) => "+" + String(digits || "").replace(/\D/g, "");
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, "0")}`;
const whenever = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—"
    : date.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
};

export default function CallingCRM() {
  const [data, setData] = React.useState(null);
  const [settings, setSettings] = React.useState(null);
  const [bots, setBots] = React.useState([]);
  const [draftSettings, setDraftSettings] = React.useState(null);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [status, setStatus] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState("");
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [importResult, setImportResult] = React.useState(null);
  const [addOpen, setAddOpen] = React.useState(false);
  const [addDraft, setAddDraft] = React.useState({ name: "", phone: "", company: "", city: "", email: "", notes: "" });
  const [expanded, setExpanded] = React.useState("");
  const [history, setHistory] = React.useState({});
  // contactId -> the attempt waiting on an outcome
  const [live, setLive] = React.useState({});
  const [now, setNow] = React.useState(Date.now());
  const fileInput = React.useRef(null);

  const contacts = data?.contacts || [];
  const counts = data?.counts || {};
  const total = data?.total || 0;
  const pageSize = data?.pageSize || 100;
  const autoMinutes = settings?.autoNoAnswerMinutes ?? 3;
  const sendingBot = bots.find((bot) => bot.id === settings?.botId) || null;
  const followUpReady = !!settings?.followUpEnabled && !!sendingBot?.active;

  const load = React.useCallback(async (nextPage = page) => {
    const result = await api.callingCrmContacts({ page: nextPage, status, q: search });
    setData(result);
    // Resume any attempt still open — a refresh, or another tab, must not lose it.
    setLive((current) => {
      const resumed = { ...current };
      for (const contact of result.contacts || []) {
        if (contact.pending_call_id) {
          resumed[contact.id] = resumed[contact.id]?.callId === contact.pending_call_id
            ? resumed[contact.id]
            : { callId: contact.pending_call_id, startedAt: new Date(contact.pending_dialed_at).getTime() };
        } else delete resumed[contact.id];
      }
      return resumed;
    });
    return result;
  }, [page, status, search]);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([api.callingCrmSettings(), api.callingCrmContacts({ page, status, q: search })])
      .then(([config, list]) => {
        if (!active) return;
        setSettings(config.settings);
        setBots(config.bots || []);
        setDraftSettings((draft) => draft || config.settings);
        setData(list);
        setLive(Object.fromEntries((list.contacts || []).filter((c) => c.pending_call_id)
          .map((c) => [c.id, { callId: c.pending_call_id, startedAt: new Date(c.pending_dialed_at).getTime() }])));
        setError("");
      })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, status, search]);

  // One ticker for every open call's timer.
  const hasLive = Object.keys(live).length > 0;
  React.useEffect(() => {
    if (!hasLive) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasLive]);

  const flash = (message) => { setNotice(message); setError(""); };

  const dial = async (contact) => {
    setError("");
    try {
      const result = await api.dialCallingCrmContact(contact.id);
      setLive((current) => ({ ...current, [contact.id]: { callId: result.call.id, startedAt: Date.now() } }));
      setNow(Date.now());
      setData((current) => current && {
        ...current,
        contacts: current.contacts.map((row) => row.id === contact.id
          ? { ...row, attempts: Number(row.attempts || 0) + 1, last_called_at: new Date().toISOString() }
          : row),
      });
    } catch (e) {
      setError(`Could not start tracking this call: ${e.message}`);
    }
  };

  const mark = async (contact, outcome) => {
    const open = live[contact.id];
    if (!open) return;
    setBusy(contact.id);
    setError("");
    try {
      const seconds = Math.round((Date.now() - open.startedAt) / 1000);
      const result = await api.markCallingCrmOutcome(open.callId, outcome, seconds);
      setLive((current) => { const next = { ...current }; delete next[contact.id]; return next; });
      if (outcome === "no_answer") {
        const followUp = result.followUp || {};
        if (followUp.status === "sent") flash(`No answer recorded. WhatsApp follow-up sent to ${prettyPhone(contact.phone)}.`);
        else if (followUp.status === "skipped") flash("No answer recorded. Follow-up messages are switched off.");
        else setError(`No answer recorded, but the WhatsApp follow-up failed: ${followUp.error}`);
      } else flash(`${prettyPhone(contact.phone)} marked as picked up.`);
      await load();
      if (expanded === contact.id) openHistory(contact.id, true);
    } catch (e) {
      setError(e.message);
      await load().catch(() => {});
    } finally {
      setBusy("");
    }
  };

  const discard = async (contact) => {
    const open = live[contact.id];
    if (!open) return;
    setBusy(contact.id);
    try {
      await api.markCallingCrmOutcome(open.callId, "cancelled", 0);
      setLive((current) => { const next = { ...current }; delete next[contact.id]; return next; });
      flash("Attempt discarded. No follow-up will be sent.");
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };

  const setContactStatus = async (contact, nextStatus) => {
    try {
      await api.updateCallingCrmContact(contact.id, { status: nextStatus });
      await load();
    } catch (e) { setError(e.message); }
  };

  const remove = async (contact) => {
    setBusy(contact.id);
    try {
      await api.deleteCallingCrmContact(contact.id);
      flash(`${contact.name || prettyPhone(contact.phone)} removed from the list.`);
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };

  const openHistory = async (contactId, force = false) => {
    if (expanded === contactId && !force) { setExpanded(""); return; }
    setExpanded(contactId);
    try {
      const result = await api.callingCrmCalls(contactId);
      setHistory((current) => ({ ...current, [contactId]: result.calls || [] }));
    } catch (e) { setError(e.message); }
  };

  const addContact = async () => {
    setBusy("add");
    setError("");
    try {
      await api.addCallingCrmContact(addDraft);
      setAddDraft({ name: "", phone: "", company: "", city: "", email: "", notes: "" });
      setAddOpen(false);
      flash("Number added to your calling list.");
      setPage(1);
      await load(1);
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };

  const importFile = async (file) => {
    if (!file) return;
    setBusy("import");
    setError("");
    setImportResult(null);
    try {
      const result = await api.importCallingCrmFile(file);
      setImportResult(result);
      setNotice("");
      setPage(1);
      await load(1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const saveSettings = async () => {
    setBusy("settings");
    setError("");
    try {
      const result = await api.saveCallingCrmSettings(draftSettings);
      setSettings(result.settings);
      setDraftSettings(result.settings);
      flash("Follow-up settings saved.");
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };

  const editDraft = (patch) => setDraftSettings((current) => ({ ...current, ...patch }));
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return <div className="fbw-page fbc">
    <div className="fbc-stats">
      {[["Total numbers", Object.values(counts).reduce((sum, n) => sum + n, 0)],
        ["Not called yet", counts.new || 0],
        ["Picked up", counts.answered || 0],
        ["No answer", counts.no_answer || 0]].map(([label, value]) =>
        <div className="fbc-stat" key={label}><b>{value}</b><span>{label}</span></div>)}
    </div>

    <div className="fbc-bar">
      <input
        value={query} onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { setPage(1); setSearch(query.trim()); } }}
        placeholder="Search name, number, company or city…" aria-label="Search the calling list"
        style={{ ...field, maxWidth: 300 }}/>
      <button className="fbw-secondary" onClick={() => { setPage(1); setSearch(query.trim()); }}>Search</button>
      <select value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }} aria-label="Filter by status" style={{ ...field, maxWidth: 180 }}>
        <option value="">All statuses</option>
        {(data?.statuses || Object.keys(STATUS_LABELS)).map((key) =>
          <option key={key} value={key}>{STATUS_LABELS[key] || key}{counts[key] ? ` (${counts[key]})` : ""}</option>)}
      </select>
      <span style={{ flex: 1 }}/>
      <button className="fbw-secondary" onClick={() => setAddOpen((open) => !open)}>＋ Add number</button>
      <button className="fbw-secondary" disabled={busy === "import"} onClick={() => fileInput.current?.click()}>
        {busy === "import" ? "Reading file…" : "↥ Import Excel"}
      </button>
      <button className="fbw-primary" onClick={() => setSettingsOpen((open) => !open)}>
        {settingsOpen ? "Hide follow-up settings" : "⚙ Follow-up settings"}
      </button>
      <input ref={fileInput} type="file" accept=".xlsx,.csv,text/csv" style={{ display: "none" }}
        onChange={(e) => importFile(e.target.files?.[0])}/>
    </div>

    {!loading && !followUpReady && <div className="fbc-warn">
      <b>Missed-call follow-ups are not being sent yet.</b>
      <span>{!settings?.followUpEnabled
        ? "Follow-up messages are switched off in Follow-up settings."
        : !settings?.botId
          ? "Pick which of your WhatsApp bots should send them in Follow-up settings."
          : `Activate "${sendingBot?.name || "the selected bot"}" on a WhatsApp provider — an inactive bot cannot send.`}</span>
      <button className="fbw-secondary" onClick={() => setSettingsOpen(true)}>Open settings →</button>
    </div>}

    {error && <div role="alert" className="fbc-error">{error}</div>}
    {notice && <div className="fbc-notice">{notice}</div>}

    {importResult && <div className="fbc-notice" style={{ display: "block" }}>
      <b>Imported {importResult.imported} {importResult.imported === 1 ? "number" : "numbers"}.</b>
      <div style={{ marginTop: 6, color: "#5e6f64" }}>
        {importResult.rowsRead} rows read
        {importResult.alreadyInList ? ` · ${importResult.alreadyInList} already in your list` : ""}
        {importResult.repeatedInFile ? ` · ${importResult.repeatedInFile} repeated in the file` : ""}
        {importResult.invalid ? ` · ${importResult.invalid} with no readable number` : ""}
      </div>
      <div style={{ marginTop: 6, color: "#5e6f64" }}>
        Columns used: {Object.entries(importResult.mappedColumns || {}).map(([mappedField, column]) => `${mappedField} ← "${column}"`).join(", ") || "none"}
      </div>
      <button className="fbw-secondary" style={{ marginTop: 10 }} onClick={() => setImportResult(null)}>Dismiss</button>
    </div>}

    {addOpen && <section style={{ ...card, marginBottom: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 850, marginBottom: 12 }}>Add one number</div>
      <div className="fbc-form">
        {[["phone", "Phone number", `e.g. 98765 43210 or +1 415 555 0123`],
          ["name", "Name", "Ravi Sharma"],
          ["company", "Company", "Ravi Traders"],
          ["city", "City", "Pune"],
          ["email", "Email", "ravi@example.com"]].map(([key, label, placeholder]) =>
          <label key={key}><span>{label}</span>
            <input value={addDraft[key]} onChange={(e) => setAddDraft({ ...addDraft, [key]: e.target.value })}
              placeholder={placeholder} style={field}/>
          </label>)}
        <label style={{ gridColumn: "1 / -1" }}><span>Notes</span>
          <input value={addDraft.notes} onChange={(e) => setAddDraft({ ...addDraft, notes: e.target.value })}
            placeholder="Anything the caller should know before dialling" style={field}/>
        </label>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 13 }}>
        <button className="fbw-primary" disabled={busy === "add" || !addDraft.phone.trim()} onClick={addContact}>
          {busy === "add" ? "Adding…" : "Add to list"}
        </button>
        <button className="fbw-secondary" onClick={() => setAddOpen(false)}>Cancel</button>
      </div>
      <p style={{ fontSize: 10.5, color: "#87938a", margin: "11px 0 0", lineHeight: 1.6 }}>
        A number without a country code is dialled with {settings?.defaultCountryCode || "+91"}, which you can change in Follow-up settings.
      </p>
    </section>}

    {settingsOpen && draftSettings && <section style={{ ...card, marginBottom: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 850 }}>Follow-up settings</div>
      <p style={{ fontSize: 11, color: "#78877d", lineHeight: 1.7, margin: "6px 0 15px" }}>
        When a call goes unanswered, this is the message that reaches the number — sent from one of your own
        WhatsApp bots, so the reply arrives in your Inbox like any other conversation.
      </p>

      <label className="fbc-switch">
        <input type="checkbox" checked={draftSettings.followUpEnabled}
          onChange={(e) => editDraft({ followUpEnabled: e.target.checked })}/>
        <span>Send a WhatsApp message when a call is not answered</span>
      </label>

      <div className="fbc-form" style={{ marginTop: 14 }}>
        <label><span>Send from this bot</span>
          <select value={draftSettings.botId || ""} onChange={(e) => editDraft({ botId: e.target.value })} style={field}>
            <option value="">— choose a bot —</option>
            {bots.map((bot) => <option key={bot.id} value={bot.id}>
              {bot.name} · {bot.provider}{bot.active ? "" : " (not active)"}
            </option>)}
          </select>
        </label>
        <label><span>Mark unanswered after</span>
          <select value={draftSettings.autoNoAnswerMinutes} onChange={(e) => editDraft({ autoNoAnswerMinutes: Number(e.target.value) })} style={field}>
            {[1, 2, 3, 5, 10, 15, 30].map((minutes) => <option key={minutes} value={minutes}>{minutes} minute{minutes === 1 ? "" : "s"}</option>)}
            <option value={0}>Never — I will always mark it myself</option>
          </select>
        </label>
        <label><span>Default country code</span>
          <input value={draftSettings.defaultCountryCode}
            onChange={(e) => editDraft({ defaultCountryCode: e.target.value })} placeholder="+91" style={field}/>
        </label>
      </div>

      <label style={{ display: "block", marginTop: 15 }}>
        <span style={{ display: "block", fontSize: 11, fontWeight: 750, marginBottom: 6 }}>Message</span>
        <textarea rows={4} value={draftSettings.messageTemplate}
          onChange={(e) => editDraft({ messageTemplate: e.target.value })} style={{ ...field, resize: "vertical" }}/>
      </label>
      <p style={{ fontSize: 10.5, color: "#87938a", margin: "7px 0 0", lineHeight: 1.7 }}>
        Use <code>{"{{name}}"}</code>, <code>{"{{company}}"}</code>, <code>{"{{city}}"}</code>, <code>{"{{phone}}"}</code> and <code>{"{{bot}}"}</code> to
        fill in each contact's details. Write it in whatever language your customers read.
      </p>

      {sendingBot?.provider === "meta" && <div className="fbc-warn" style={{ marginTop: 15 }}>
        <b>This bot sends on the WhatsApp Cloud API, which needs an approved template for cold numbers.</b>
        <span>
          Meta only delivers free-form text to someone who messaged your business in the last 24 hours. An imported
          number never has, so name an approved template below and the message above is used for your own records
          while Meta sends the template (the contact's name fills its first <code>{"{{1}}"}</code> placeholder).
          Leave it empty if every number on your list already chats with this bot.
        </span>
        <div className="fbc-form" style={{ width: "100%", marginTop: 4 }}>
          <label><span>Template name</span>
            <input value={draftSettings.metaTemplateName} placeholder="missed_call_followup"
              onChange={(e) => editDraft({ metaTemplateName: e.target.value })} style={field}/>
          </label>
          <label><span>Template language</span>
            <input value={draftSettings.metaTemplateLanguage} placeholder="en"
              onChange={(e) => editDraft({ metaTemplateLanguage: e.target.value })} style={field}/>
          </label>
        </div>
      </div>}

      <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
        <button className="fbw-primary" disabled={busy === "settings"} onClick={saveSettings}>
          {busy === "settings" ? "Saving…" : "Save settings"}
        </button>
        <button className="fbw-secondary" onClick={() => setDraftSettings(settings)}>Reset</button>
      </div>
    </section>}

    <div className="fbc-table-wrap">
      <table className="fbc-table">
        <thead><tr>
          <th>Name</th><th>Number</th><th>Company</th><th>City</th>
          <th>Status</th><th style={{ textAlign: "right" }}>Tries</th><th>Last called</th><th>Call</th><th/>
        </tr></thead>
        <tbody>
          {loading && <tr><td colSpan={9} style={{ padding: 26, textAlign: "center", color: "#89958d" }}>Loading your calling list…</td></tr>}
          {!loading && !contacts.length && <tr><td colSpan={9} style={{ padding: 0 }}>
            <div className="fbw-empty" style={{ padding: 34 }}>
              {search || status
                ? "No numbers match this filter."
                : "No numbers yet. Import an Excel sheet with a Phone column, or add one number by hand."}
            </div>
          </td></tr>}
          {contacts.map((contact) => {
            const open = live[contact.id];
            const elapsed = open ? Math.max(0, Math.round((now - open.startedAt) / 1000)) : 0;
            const autoIn = open && autoMinutes > 0 ? autoMinutes * 60 - elapsed : null;
            const working = busy === contact.id;
            return <React.Fragment key={contact.id}>
              <tr className={open ? "fbc-row fbc-row-live" : "fbc-row"}>
                <td><button className="fbc-link" onClick={() => openHistory(contact.id)} title="Show call history">
                  {contact.name || <span style={{ color: "#9aa59d" }}>No name</span>}
                </button></td>
                <td style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{prettyPhone(contact.phone)}</td>
                <td>{contact.company || "—"}</td>
                <td>{contact.city || "—"}</td>
                <td>
                  <select className="fbc-status-select" value={contact.status}
                    onChange={(e) => setContactStatus(contact, e.target.value)} aria-label="Change status"
                    style={{ background: (STATUS_TONES[contact.status] || STATUS_TONES.new)[0],
                             color: (STATUS_TONES[contact.status] || STATUS_TONES.new)[1] }}>
                    {(data?.statuses || Object.keys(STATUS_LABELS)).map((key) =>
                      <option key={key} value={key}>{STATUS_LABELS[key] || key}</option>)}
                  </select>
                </td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{contact.attempts || 0}</td>
                <td style={{ whiteSpace: "nowrap", color: "#78867d" }}>{whenever(contact.last_called_at)}</td>
                <td>
                  {!open && <a className="fbc-call" href={`tel:${prettyPhone(contact.phone)}`} onClick={() => dial(contact)}>
                    <span aria-hidden>📞</span> Call
                  </a>}
                  {open && <div className="fbc-live">
                    <div className="fbc-live-time"><span className="fbc-dot"/> Calling… {clock(elapsed)}</div>
                    <div className="fbc-live-actions">
                      <button className="fbc-yes" disabled={working} onClick={() => mark(contact, "answered")}>Picked up</button>
                      <button className="fbc-no" disabled={working} onClick={() => mark(contact, "no_answer")}>No answer</button>
                      <button className="fbc-drop" disabled={working} title="Discard this attempt — no follow-up" onClick={() => discard(contact)}>✕</button>
                    </div>
                    {autoIn !== null && <div className="fbc-auto">
                      {autoIn > 0
                        ? `Unmarked, this becomes "no answer" in ${clock(autoIn)} and the WhatsApp goes out.`
                        : "Being marked as no answer…"}
                    </div>}
                  </div>}
                </td>
                <td>
                  <button className="fbc-trash" disabled={working} title="Remove from list" onClick={() => remove(contact)}>🗑</button>
                </td>
              </tr>
              {expanded === contact.id && <tr className="fbc-detail"><td colSpan={9}>
                <div className="fbc-detail-grid">
                  <div>
                    <b>Call history</b>
                    {!(history[contact.id] || []).length && <p>No completed calls yet.</p>}
                    {(history[contact.id] || []).map((call) => <div className="fbc-history-row" key={call.id}>
                      <span className="fbc-history-when">{whenever(call.dialed_at)}</span>
                      <span>{{ answered: "Picked up", no_answer: "No answer", cancelled: "Discarded", pending: "Waiting for an outcome" }[call.outcome] || call.outcome}</span>
                      <span style={{ color: "#89958d" }}>
                        {call.resolved_by === "auto" ? "marked automatically" : call.resolved_by === "redial" ? "superseded by a redial" : call.resolved_by ? "marked by you" : ""}
                      </span>
                      <span className={"fbc-follow fbc-follow-" + call.follow_up_status}>
                        {{ sent: "WhatsApp sent", failed: "WhatsApp failed", skipped: "Follow-up off", none: "" }[call.follow_up_status] || ""}
                      </span>
                      {call.follow_up_error && <span className="fbc-history-error">{call.follow_up_error}</span>}
                      {call.follow_up_text && <span className="fbc-history-text">“{call.follow_up_text}”</span>}
                    </div>)}
                  </div>
                  <div>
                    <b>Notes</b>
                    <p>{contact.notes || "—"}</p>
                    <b style={{ marginTop: 12, display: "block" }}>Email</b>
                    <p>{contact.email || "—"}</p>
                  </div>
                </div>
              </td></tr>}
            </React.Fragment>;
          })}
        </tbody>
      </table>
    </div>

    {total > pageSize && <div className="fbc-pager">
      <span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total.toLocaleString()}</span>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="fbw-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Previous</button>
        <button className="fbw-secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next →</button>
      </div>
    </div>}

    <style>{`
      .fbc .fbc-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-bottom:14px}
      .fbc .fbc-stat{background:#fff;border:1px solid #e5ebe6;border-radius:12px;padding:14px 16px}
      .fbc .fbc-stat b{display:block;font-size:23px;font-weight:850;color:#17301f;line-height:1.1}
      .fbc .fbc-stat span{display:block;font-size:10px;color:#87938a;margin-top:5px}
      .fbc .fbc-bar{display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin-bottom:14px}
      .fbc .fbc-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px}
      .fbc .fbc-form label{min-width:0}
      .fbc .fbc-form label>span{display:block;font-size:11px;font-weight:750;margin-bottom:6px}
      .fbc .fbc-switch{display:flex;align-items:center;gap:9px;font-size:11.5px;font-weight:700;color:#31583d}
      .fbc .fbc-switch input{width:16px;height:16px;accent-color:#0b7650}
      .fbc .fbc-error{margin-bottom:12px;padding:12px 14px;border-radius:10px;background:#fff1f0;border:1px solid #f5d2ce;color:#a12c24;font-size:11px;line-height:1.6}
      .fbc .fbc-notice{margin-bottom:12px;padding:12px 14px;border-radius:10px;background:#eef6f0;border:1px solid #dceade;color:#285b3c;font-size:11px;line-height:1.6}
      .fbc .fbc-warn{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px;padding:13px 15px;border-radius:11px;background:#fffaf0;border:1px solid #f0dfb8}
      .fbc .fbc-warn b{font-size:11.5px;color:#8a5a12;flex-basis:100%}
      .fbc .fbc-warn span{font-size:11px;color:#8a7352;line-height:1.65;flex:1 1 320px}
      .fbc .fbc-warn code{background:#fff;border:1px solid #eadcbc;border-radius:4px;padding:1px 4px;font-size:10px}
      .fbc .fbc-table-wrap{overflow-x:auto;background:#fff;border:1px solid #e6ece7;border-radius:13px}
      .fbc .fbc-table{width:100%;border-collapse:collapse;font-size:11px;min-width:940px}
      .fbc .fbc-table th{text-align:left;padding:11px 12px;border-bottom:1px solid #e8eee9;color:#87938a;font-size:9.5px;font-weight:850;letter-spacing:.6px;text-transform:uppercase;white-space:nowrap}
      .fbc .fbc-table td{padding:10px 12px;border-bottom:1px solid #f0f3f0;vertical-align:top;color:#33493b}
      .fbc .fbc-row:hover>td{background:#fafcfa}
      .fbc .fbc-row-live>td{background:#f4fbf7}
      .fbc .fbc-link{border:0;background:none;padding:0;font:inherit;font-weight:750;color:#176b46;cursor:pointer;text-align:left}
      .fbc .fbc-link:hover{text-decoration:underline}
      .fbc .fbc-status-select{border:1px solid #e4ebe6;border-radius:20px;font:inherit;font-size:10px;font-weight:800;padding:5px 7px;max-width:134px;cursor:pointer}
      .fbc .fbc-call{display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border-radius:9px;background:#0b7650;color:#fff;font-size:11px;font-weight:800;text-decoration:none;white-space:nowrap}
      .fbc .fbc-call:hover{background:#09663f}
      .fbc .fbc-live{display:flex;flex-direction:column;gap:7px;min-width:210px}
      .fbc .fbc-live-time{display:flex;align-items:center;gap:7px;font-size:11px;font-weight:850;color:#0b6e4a;font-variant-numeric:tabular-nums}
      .fbc .fbc-dot{width:8px;height:8px;border-radius:50%;background:#16a34a;animation:fbc-pulse 1.1s ease-in-out infinite}
      @keyframes fbc-pulse{0%,100%{opacity:.35;transform:scale(.85)}50%{opacity:1;transform:scale(1.15)}}
      .fbc .fbc-live-actions{display:flex;gap:6px}
      .fbc .fbc-live-actions button{border:0;border-radius:8px;font:inherit;font-size:10.5px;font-weight:800;padding:7px 10px;cursor:pointer}
      .fbc .fbc-live-actions button:disabled{opacity:.55;cursor:default}
      .fbc .fbc-yes{background:#dff3e6;color:#13693d}
      .fbc .fbc-yes:hover:not(:disabled){background:#cdebd8}
      .fbc .fbc-no{background:#fde9d6;color:#99530c}
      .fbc .fbc-no:hover:not(:disabled){background:#f9ddc2}
      .fbc .fbc-drop{background:#f1f3f1;color:#6b776f}
      .fbc .fbc-auto{font-size:9.5px;color:#87938a;line-height:1.5;max-width:230px}
      .fbc .fbc-trash{border:0;background:none;font-size:13px;cursor:pointer;opacity:.5;padding:4px}
      .fbc .fbc-trash:hover:not(:disabled){opacity:1}
      .fbc .fbc-detail>td{background:#f8faf8;border-bottom:1px solid #e8eee9}
      .fbc .fbc-detail-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:22px}
      .fbc .fbc-detail-grid b{font-size:10px;font-weight:850;letter-spacing:.5px;text-transform:uppercase;color:#87938a}
      .fbc .fbc-detail-grid p{font-size:11px;color:#5e6f64;line-height:1.7;margin:6px 0 0}
      .fbc .fbc-history-row{display:flex;gap:10px;flex-wrap:wrap;align-items:baseline;padding:8px 0;border-bottom:1px solid #eef1ee;font-size:10.5px}
      .fbc .fbc-history-row:last-child{border-bottom:0}
      .fbc .fbc-history-when{font-weight:750;color:#33493b;min-width:118px}
      .fbc .fbc-follow{font-size:9.5px;font-weight:850;padding:3px 7px;border-radius:20px}
      .fbc .fbc-follow-sent{background:#e6f6ec;color:#18703f}
      .fbc .fbc-follow-failed{background:#fdeeec;color:#a63227}
      .fbc .fbc-follow-skipped{background:#f3f1f4;color:#6a5f70}
      .fbc .fbc-history-error{flex-basis:100%;color:#a63227;line-height:1.6}
      .fbc .fbc-history-text{flex-basis:100%;color:#78867d;line-height:1.7;font-style:italic}
      .fbc .fbc-pager{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:13px;font-size:10.5px;color:#829087}
      @media(max-width:760px){
        .fbc .fbc-bar>*{flex:1 1 auto}
        .fbc .fbc-detail-grid{grid-template-columns:1fr;gap:14px}
      }
    `}</style>
  </div>;
}
