import React from "react";
import { api } from "./api.js";
import { createPlivoDialer } from "./plivo-dialer.js";
import { readOutcome, watchHandset } from "./call-outcome.js";
import { TEMPLATES } from "./templates.js";

// ============================================================
// Calling CRM — the dialling list.
//
// Two ways to place the call, because the right answer depends on the machine.
//
// On a phone, a tel: link is the whole answer: it hands the number to the handset's
// own dialler and a real cellular call goes out, for nothing. That is what Call Mode
// is built around — one lead filling the screen, thumb-sized buttons, auto-advance.
//
// On a laptop, tel: is a coin toss: the operating system decides which app takes it,
// and often there is no app, or the wrong one. So browser calling places the call
// from the page over WebRTC instead. That costs per minute, and pays for itself by
// reporting whether the lead actually picked up — which no tel: link can.
//
// Either way "no answer" is what triggers the WhatsApp follow-up, and neither path
// asks the agent to do bookkeeping. Browser calling has the provider's callback.
// The tel: path times the handset instead: the dialler takes the foreground, this
// page goes hidden, and how long it stays hidden is how long the call lasted. Short
// means nobody picked up. Long means somebody did. In between it asks, because in
// between a full ring-out and a two-word brush-off genuinely look the same.
// See call-outcome.js — it is a measurement of time, not a reading of the call.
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
// Who still deserves a call, in the order Call Mode should work through them.
const WORTH_CALLING = ["new", "callback", "no_answer"];

const card = { background: "#fff", border: "1px solid #e5ebe6", borderRadius: 14, padding: 18 };
const field = {
  width: "100%", boxSizing: "border-box", border: "1px solid #dce5df", borderRadius: 9,
  padding: "10px 12px", font: "12px/1.5 inherit", color: "#24382b", background: "#fff",
};
// Where an in-flight call is written down, so a phone that discards the tab during
// the conversation does not come back with the call unaccounted for — and a call
// somebody actually took does not get a "sorry we missed you" message.
const OPEN_CALL_KEY = "flowbot_calling_open_call";
const rememberOpenCall = (entry) => {
  try { window.localStorage.setItem(OPEN_CALL_KEY, JSON.stringify(entry)); } catch { /* storage is optional */ }
};
const forgetOpenCall = () => {
  try { window.localStorage.removeItem(OPEN_CALL_KEY); } catch { /* storage is optional */ }
};
const recallOpenCall = () => {
  try {
    const raw = window.localStorage.getItem(OPEN_CALL_KEY);
    const entry = raw ? JSON.parse(raw) : null;
    // Anything older than a couple of hours is a tab left open overnight, not a call.
    return entry?.leftAt && Date.now() - entry.leftAt < 2 * 60 * 60 * 1000 ? entry : null;
  } catch { return null; }
};

// The APK is attached to a GitHub release rather than committed: an 8 MB binary
// does not belong in the repository, and a release can be replaced without one.
const ANDROID_APK_URL = "https://github.com/adityachin64-del/flowbot/releases/latest/download/flowbot-calling.apk";

const prettyPhone = (digits) => "+" + String(digits || "").replace(/\D/g, "");
const clock = (seconds) => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, "0")}`;
const whenever = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—"
    : date.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
};
// A scheduled callback, read the way a telecaller reads it: not the exact stamp but
// "overdue", "in 20m", "today 4:30pm", "Tue 11am". The tone (overdue/soon/later)
// drives the colour so a full list can be scanned at a glance.
const scheduleView = (value, now = Date.now()) => {
  if (!value) return null;
  const at = new Date(value).getTime();
  if (Number.isNaN(at)) return null;
  const diff = at - now;                       // ms until the callback; negative = overdue
  const mins = Math.round(diff / 60000);
  const d = new Date(at);
  const t = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const sameDay = new Date(now).toDateString() === d.toDateString();
  const tone = diff < 0 ? "overdue" : diff < 60 * 60000 ? "soon" : "later";
  let text;
  if (diff < 0) text = mins > -60 ? `${-mins}m overdue` : sameDay ? `Overdue · ${t}` : `Overdue · ${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
  else if (mins < 60) text = `in ${Math.max(1, mins)}m`;
  else if (sameDay) text = `Today ${t}`;
  else text = `${d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} ${t}`;
  return { text, tone, iso: value };
};
const SCHEDULE_TONES = { overdue: ["#fdeeec", "#a63227"], soon: ["#fdf1e3", "#9a5a12"], later: ["#eaf1fd", "#1d4f9c"] };
// A Date -> the value a <input type="datetime-local"> wants, in the viewer's own zone.
const toLocalInput = (value) => {
  const d = value ? new Date(value) : new Date(Date.now() + 60 * 60000);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const outcomeLabel = (outcome) =>
  ({ answered: "Picked up", no_answer: "No answer", cancelled: "Discarded", pending: "Waiting for an outcome" })[outcome] || outcome;
const resolverLabel = (by) =>
  ({ auto: "marked automatically", provider: "reported by the phone network",
     "call-log": "read from the phone's own call log", "return-timing": "read from how long the call lasted",
     redial: "superseded by a redial", agent: "marked by you" })[by] || "";

/** Narrow screens get cards and Call Mode rather than a nine-column table. */
function useNarrow(query = "(max-width: 760px)") {
  const [narrow, setNarrow] = React.useState(() =>
    typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false);
  React.useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const list = window.matchMedia(query);
    const update = (event) => setNarrow(event.matches);
    list.addEventListener("change", update);
    setNarrow(list.matches);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return narrow;
}

/* ------------------------- the live call controls ------------------------- */

/**
 * What a row (or Call Mode) shows while an attempt is open.
 *
 * With browser calling the provider decides the outcome, so there is nothing to tap —
 * until the call ends and the verdict has not arrived, at which point the manual
 * buttons appear rather than leaving the agent staring at a spinner.
 */
function LiveCall({ open, elapsed, autoIn, busy, big, onMark, onDiscard, onHangUp, onUndo, undoIn }) {
  // The handset has reported in and an outcome is about to be recorded. Nothing has
  // been sent yet — the undo window is exactly so a wrong read can be caught first.
  if (open.verdict) {
    const picked = open.verdict.outcome === "answered";
    return <div className={"fbc-live fbc-verdict" + (big ? " fbc-live-big" : "")}>
      <div className={"fbc-verdict-head " + (picked ? "yes" : "no")}>
        <span aria-hidden>{picked ? "✓" : "✕"}</span>
        {picked ? "Picked up" : "No answer"} · {clock(Math.round(open.verdict.awaySeconds))}
      </div>
      <div className="fbc-auto">{open.verdict.reason}{!picked ? " Sending the WhatsApp follow-up…" : ""}</div>
      <div className="fbc-live-actions">
        <button className="fbc-drop" disabled={busy} onClick={onUndo}>
          Undo{undoIn > 0 ? ` (${undoIn})` : ""} — it was {picked ? "no answer" : "picked up"}
        </button>
      </div>
    </div>;
  }

  const viaProvider = open.dialer === "plivo";
  const timing = !viaProvider && open.watching;
  const phaseText = !viaProvider ? `Calling… ${clock(elapsed)}`
    : open.phase === "connecting" ? "Connecting…"
    : open.phase === "ringing" ? `Ringing… ${clock(elapsed)}`
    : open.phase === "answered" ? `On call · ${clock(elapsed)}`
    : open.phase === "ended" ? "Call ended — waiting for the network's verdict…"
    : `Calling… ${clock(elapsed)}`;
  // Manual fallback: the webhook should have landed by now, so let the agent say.
  const stranded = viaProvider && open.phase === "ended" && elapsed - (open.endedAt || 0) > 15;
  const manual = !viaProvider || stranded;

  return <div className={"fbc-live" + (big ? " fbc-live-big" : "")}>
    <div className="fbc-live-time"><span className="fbc-dot"/> {phaseText}</div>
    {stranded && <div className="fbc-auto">The phone network has not reported back. Mark it yourself:</div>}
    <div className="fbc-live-actions">
      {manual && <>
        <button className="fbc-yes" disabled={busy} onClick={() => onMark("answered")}>Picked up</button>
        <button className="fbc-no" disabled={busy} onClick={() => onMark("no_answer")}>No answer</button>
      </>}
      {viaProvider && !stranded && open.phase !== "ended" &&
        <button className="fbc-no" disabled={busy} onClick={onHangUp}>Hang up</button>}
      <button className="fbc-drop" disabled={busy} title="Discard this attempt — no follow-up" onClick={onDiscard}>✕</button>
    </div>
    {timing && <div className="fbc-auto">
      Timing the call — come back here when it ends and the outcome is filled in for you.
    </div>}
    {open.hint && <div className="fbc-auto">{open.hint}</div>}
    {manual && !timing && autoIn !== null && <div className="fbc-auto">
      {autoIn > 0
        ? `Unmarked, this becomes "no answer" in ${clock(autoIn)} and the WhatsApp goes out.`
        : "Being marked as no answer…"}
    </div>}
    {viaProvider && !manual && <div className="fbc-auto">
      The outcome comes from the phone network — no tap needed.
    </div>}
  </div>;
}

/* ------------------------------- Call Mode ------------------------------- */

/**
 * One lead, the whole screen, a button you cannot miss with a thumb.
 *
 * This is the phone answer. An agent working a list of two hundred numbers is not
 * reading a table on a 6-inch screen; they want the next number, a big Call, and
 * two big buttons afterwards — then the next number, automatically.
 */
function CallMode({ queue, index, contact, live, now, busy, dialer, settings, undoIn, onDial, onMark, onDiscard, onHangUp, onUndo, onMove, onExit, error }) {
  const open = contact ? live[contact.id] : null;
  const elapsed = open ? Math.max(0, Math.round((now - open.startedAt) / 1000)) : 0;
  const autoMinutes = settings?.autoNoAnswerMinutes ?? 3;
  const autoIn = open && autoMinutes > 0 && open.dialer !== "plivo" ? autoMinutes * 60 - elapsed : null;
  const done = !contact;

  return <div className="fbc-mode">
    <div className="fbc-mode-bar">
      <button className="fbc-mode-back" onClick={onExit}>← List</button>
      <span className="fbc-mode-count">{done ? `${queue.length} done` : `${index + 1} of ${queue.length}`}</span>
    </div>
    <div className="fbc-mode-progress"><span style={{ width: `${queue.length ? (index / queue.length) * 100 : 100}%` }}/></div>

    {error && <div className="fbc-error" style={{ margin: "14px 0 0" }}>{error}</div>}

    {done && <div className="fbc-mode-done">
      <div className="fbc-mode-tick">✓</div>
      <h3>That's the whole list.</h3>
      <p>Every number here has been called. Import more, or go back to see how they went.</p>
      <button className="fbw-primary" onClick={onExit}>Back to the list</button>
    </div>}

    {!done && <div className="fbc-mode-card">
      <div className="fbc-mode-name">{contact.name || "No name"}</div>
      <div className="fbc-mode-sub">
        {[contact.company, contact.city].filter(Boolean).join(" · ") || "No company on file"}
      </div>
      <a className="fbc-mode-number" href={`tel:${prettyPhone(contact.phone)}`}>{prettyPhone(contact.phone)}</a>
      {contact.notes && <div className="fbc-mode-note">{contact.notes}</div>}
      {!!contact.attempts && <div className="fbc-mode-tries">
        Tried {contact.attempts} {contact.attempts === 1 ? "time" : "times"} · last {whenever(contact.last_called_at)}
      </div>}

      {!open && <>
        {dialer === "plivo"
          // advance: in Call Mode an outcome the agent never typed should still move
          // the queue on, or the automatic reading saves a tap and costs a scroll.
          ? <button className="fbc-mode-call" onClick={() => onDial(contact, { advance: true })}><span aria-hidden>📞</span> Call</button>
          : <a className="fbc-mode-call" href={`tel:${prettyPhone(contact.phone)}`} onClick={() => onDial(contact, { advance: true })}>
              <span aria-hidden>📞</span> Call
            </a>}
        <div className="fbc-mode-skip">
          <button onClick={() => onMove(-1)} disabled={index <= 0}>← Previous</button>
          <button onClick={() => onMove(1)}>Skip →</button>
        </div>
      </>}

      {open && <LiveCall
        open={open} elapsed={elapsed} autoIn={autoIn} busy={busy === contact.id} big
        undoIn={undoIn[contact.id] ?? 0}
        onMark={(outcome) => onMark(contact, outcome, { advance: true })}
        onUndo={() => onUndo(contact, { advance: true })}
        onDiscard={() => onDiscard(contact)}
        onHangUp={onHangUp}/>}
    </div>}
  </div>;
}

/* ------------------------------ the page ------------------------------ */

export default function CallingCRM() {
  const [data, setData] = React.useState(null);
  const [settings, setSettings] = React.useState(null);
  const [bots, setBots] = React.useState([]);
  const [draftSettings, setDraftSettings] = React.useState(null);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [status, setStatus] = React.useState("");
  const [view, setView] = React.useState("");          // "" | "due" — the callbacks-due working view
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
  const [noteDrafts, setNoteDrafts] = React.useState({});   // contactId -> unsaved notes text
  const [scheduleFor, setScheduleFor] = React.useState(null); // contactId whose callback picker is open
  const [scheduleDraft, setScheduleDraft] = React.useState("");
  // contactId -> the attempt waiting on an outcome
  const [live, setLive] = React.useState({});
  const [now, setNow] = React.useState(Date.now());
  const [modeOn, setModeOn] = React.useState(false);
  const [modeIndex, setModeIndex] = React.useState(0);
  const fileInput = React.useRef(null);
  const plivoRef = React.useRef(null);
  const pollers = React.useRef({});
  const watchers = React.useRef({});   // contactId -> stop watching the handset
  // The open attempts, readable from a callback that outlives the render it was made
  // in. A timer firing six seconds later closed over a `live` from before the dial,
  // found nothing there, and silently recorded nothing at all.
  const liveRef = React.useRef({});
  // The load effect runs above where handsetReturned is declared, and needs the
  // current one, not a copy frozen at mount.
  const handsetReturnedRef = React.useRef(() => {});
  const undoTimers = React.useRef({}); // contactId -> the pending auto-record
  const [undoIn, setUndoIn] = React.useState({});
  const [pairing, setPairing] = React.useState(null);   // { code, expiresAt }
  const [codeCopied, setCodeCopied] = React.useState(false);
  const narrow = useNarrow();

  liveRef.current = live;

  const contacts = data?.contacts || [];
  const counts = data?.counts || {};
  const dueCount = data?.dueCount || 0;
  const total = data?.total || 0;
  const pageSize = data?.pageSize || 100;
  const autoMinutes = settings?.autoNoAnswerMinutes ?? 3;
  const dialer = settings?.dialer || "browser";
  const sendingBot = bots.find((bot) => bot.id === settings?.botId) || null;
  const followUpReady = !!settings?.followUpEnabled && !!sendingBot?.active
    && (settings?.followUpMode !== "flow" || !!sendingBot?.canRunMissedCall);
  const queue = React.useMemo(() => contacts.filter((c) => WORTH_CALLING.includes(c.status)), [contacts]);

  /* --------------------------- loading --------------------------- */

  const resume = (rows) => setLive((current) => {
    const next = { ...current };
    for (const contact of rows || []) {
      if (contact.pending_call_id) {
        if (next[contact.id]?.callId !== contact.pending_call_id) {
          next[contact.id] = {
            callId: contact.pending_call_id,
            startedAt: new Date(contact.pending_dialed_at).getTime(),
            dialer: "browser",     // a resumed attempt is only ever waiting on a tap
            phase: "dialing",
          };
        }
      } else delete next[contact.id];
    }
    return next;
  });

  const load = React.useCallback(async (nextPage = page) => {
    const result = await api.callingCrmContacts({ page: nextPage, status, q: search, view });
    setData(result);
    resume(result.contacts);
    return result;
  }, [page, status, search, view]);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([api.callingCrmSettings(), api.callingCrmContacts({ page, status, q: search, view })])
      .then(([config, list]) => {
        if (!active) return;
        setSettings(config.settings);
        setBots(config.bots || []);
        setDraftSettings((draft) => draft || config.settings);
        setData(list);
        resume(list.contacts);
        setError("");
        // The tab was discarded mid-call and has just come back. The length is still
        // knowable — it is now minus the moment the dialler took over — so read it
        // rather than letting the server's timer call a real conversation a miss.
        const stranded = recallOpenCall();
        forgetOpenCall();
        const contact = stranded && (list.contacts || []).find((c) => c.id === stranded.contactId);
        if (contact?.pending_call_id) {
          setLive((current) => ({
            ...current,
            [contact.id]: { callId: contact.pending_call_id, startedAt: stranded.leftAt, dialer: "browser", phase: "dialing" },
          }));
          const awaySeconds = (Date.now() - stranded.leftAt) / 1000;
          setTimeout(() => handsetReturnedRef.current(contact, contact.pending_call_id, awaySeconds, stranded.bands, {}), 0);
        }
      })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, status, search, view]);

  // One ticker for every open call's timer — and for the pairing code's countdown,
  // so the agent can see it going stale rather than finding out when it fails.
  const hasLive = Object.keys(live).length > 0;
  const needsTicker = hasLive || !!pairing;
  React.useEffect(() => {
    if (!needsTicker) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [needsTicker]);

  // The softphone is only built when browser calling is on, and torn down with the page.
  React.useEffect(() => {
    if (dialer !== "plivo") return undefined;
    const dialerClient = createPlivoDialer({
      getToken: () => api.callingCrmVoiceToken(),
      onState: ({ phase, detail }) => {
        if (phase === "failed" && detail) setError(detail);
        setLive((current) => {
          const id = Object.keys(current).find((key) => current[key].dialer === "plivo");
          if (!id) return current;
          const at = Math.round((Date.now() - current[id].startedAt) / 1000);
          return { ...current, [id]: { ...current[id], phase, endedAt: phase === "ended" ? at : current[id].endedAt } };
        });
      },
    });
    plivoRef.current = dialerClient;
    return () => { dialerClient.destroy(); plivoRef.current = null; };
  }, [dialer]);

  React.useEffect(() => () => {
    for (const timer of Object.values(pollers.current)) clearInterval(timer);
    for (const stop of Object.values(watchers.current)) stop();
    for (const t of Object.values(undoTimers.current)) { clearTimeout(t.commit); clearInterval(t.tick); }
    pollers.current = {};
    watchers.current = {};
    undoTimers.current = {};
  }, []);

  /* --------------------------- the call --------------------------- */

  const flash = (message) => { setNotice(message); setError(""); };

  const clearLive = (contactId) => setLive((current) => {
    const next = { ...current };
    delete next[contactId];
    return next;
  });

  const stopPolling = (contactId) => {
    if (pollers.current[contactId]) {
      clearInterval(pollers.current[contactId]);
      delete pollers.current[contactId];
    }
  };

  const stopWatching = (contactId) => {
    watchers.current[contactId]?.();
    delete watchers.current[contactId];
    forgetOpenCall();
    const pending = undoTimers.current[contactId];
    if (pending) { clearTimeout(pending.commit); clearInterval(pending.tick); }
    delete undoTimers.current[contactId];
    setUndoIn((current) => { const next = { ...current }; delete next[contactId]; return next; });
  };

  const UNDO_SECONDS = 6;

  /**
   * The handset handed the page back. Decide from how long it was gone, show what
   * was decided, and give the agent a moment to say otherwise before anything is
   * recorded — the WhatsApp goes out on the record, so the undo has to come first.
   */
  const handsetReturned = (contact, callId, awaySeconds, bands, options) => {
    const { outcome, reason } = readOutcome({ awaySeconds, ...bands });
    if (!outcome) {
      // Too close to call. The manual buttons are already there; just say why.
      setLive((current) => current[contact.id]
        ? { ...current, [contact.id]: { ...current[contact.id], watching: false, hint: reason } }
        : current);
      return;
    }
    setLive((current) => current[contact.id]
      ? { ...current, [contact.id]: { ...current[contact.id], watching: false, verdict: { outcome, awaySeconds, reason } } }
      : current);

    setUndoIn((current) => ({ ...current, [contact.id]: UNDO_SECONDS }));
    const tick = setInterval(() => setUndoIn((current) =>
      ({ ...current, [contact.id]: Math.max(0, (current[contact.id] ?? 0) - 1) })), 1000);
    const commit = setTimeout(() => {
      stopWatching(contact.id);
      mark(contact, outcome, { ...options, awaySeconds, detectedBy: "return-timing" });
    }, UNDO_SECONDS * 1000);
    undoTimers.current[contact.id] = { commit, tick };
  };

  handsetReturnedRef.current = handsetReturned;

  /** "It was the other one." Record the opposite, straight away. */
  const undoVerdict = (contact, options = {}) => {
    const open = liveRef.current[contact.id];
    if (!open?.verdict) return;
    const flipped = open.verdict.outcome === "answered" ? "no_answer" : "answered";
    stopWatching(contact.id);
    mark(contact, flipped, { ...options, awaySeconds: open.verdict.awaySeconds });
  };

  const reportFollowUp = (followUp, contact) => {
    if (followUp?.status === "sent") flash(`No answer. WhatsApp follow-up sent to ${prettyPhone(contact.phone)}.`);
    else if (followUp?.status === "skipped") flash("No answer recorded. Follow-up messages are switched off.");
    else if (followUp?.status === "failed") setError(`No answer recorded, but the WhatsApp follow-up failed: ${followUp.error}`);
  };

  // Browser calling hands the verdict to the phone network, so the page watches the
  // call row until the provider's callback has settled it.
  const watchCall = (contact, callId, { advance = false } = {}) => {
    stopPolling(contact.id);
    let ticks = 0;
    pollers.current[contact.id] = setInterval(async () => {
      ticks++;
      try {
        const { call } = await api.callingCrmCall(callId);
        if (["pending", "resolving", "sweeping"].includes(call.outcome)) {
          if (ticks > 80) stopPolling(contact.id);   // ~4 minutes, then leave it to the sweep
          return;
        }
        stopPolling(contact.id);
        clearLive(contact.id);
        if (call.outcome === "no_answer") {
          reportFollowUp({ status: call.follow_up_status, error: call.follow_up_error }, contact);
        } else if (call.outcome === "answered") {
          flash(`${prettyPhone(contact.phone)} picked up · ${clock(call.duration_seconds)}.`);
        }
        await load();
        if (advance) setModeIndex((at) => at + 1);
      } catch { /* a dropped poll is harmless; the next tick tries again */ }
    }, 2500);
  };

  const dial = async (contact, options = {}) => {
    setError("");
    // Arm the watch BEFORE the round trip, not after it. The anchor hands the number
    // to the dialler the instant it is tapped, so on a phone this page is already in
    // the background while the dial POST is still in flight — and a watch armed after
    // the response would have missed the very moment it exists to catch. If the
    // handset reports back first, the measurement waits here for the call id.
    const bands = dialer !== "plivo" && settings?.detectByReturn
      ? { noAnswerUnderSeconds: settings.noAnswerUnderSeconds, answeredOverSeconds: settings.answeredOverSeconds }
      : null;
    let liveCallId = null;
    let measuredEarly = null;
    if (bands) {
      stopWatching(contact.id);
      watchers.current[contact.id] = watchHandset({
        onLeave: ({ leftAt }) => rememberOpenCall({ contactId: contact.id, leftAt, bands }),
        onReturn: ({ awaySeconds }) => {
          forgetOpenCall();
          if (liveCallId) handsetReturned(contact, liveCallId, awaySeconds, bands, options);
          else measuredEarly = awaySeconds;
        },
      });
    }
    try {
      const result = await api.dialCallingCrmContact(contact.id);
      liveCallId = result.call.id;
      setLive((current) => ({
        ...current,
        [contact.id]: {
          callId: result.call.id, startedAt: Date.now(),
          dialer: result.dialer, phase: result.dialer === "plivo" ? "connecting" : "dialing",
        },
      }));
      setNow(Date.now());
      setData((current) => current && {
        ...current,
        contacts: current.contacts.map((row) => row.id === contact.id
          ? { ...row, attempts: Number(row.attempts || 0) + 1, last_called_at: new Date().toISOString() }
          : row),
      });
      if (bands && result.dialer !== "plivo") {
        setLive((current) => current[contact.id]
          ? { ...current, [contact.id]: { ...current[contact.id], watching: true } }
          : current);
        // The call ended before its own dial request came back — a very short ring,
        // or a slow network. Apply it now that there is a call to apply it to.
        if (measuredEarly != null) {
          const away = measuredEarly;
          setTimeout(() => handsetReturned(contact, result.call.id, away, bands, options), 0);
        }
      } else if (!bands) {
        stopWatching(contact.id);
      }
      if (result.dialer === "plivo" && result.plivo) {
        watchCall(contact, result.call.id, options);
        try {
          await plivoRef.current?.call(result.plivo.to, result.plivo.extraHeaders);
        } catch (e) {
          setError(`Browser call failed: ${e.message}`);
          setLive((current) => ({ ...current, [contact.id]: { ...current[contact.id], phase: "ended", endedAt: 0 } }));
        }
      }
    } catch (e) {
      stopWatching(contact.id);   // nothing to record against, so stop listening
      setError(`Could not start tracking this call: ${e.message}`);
    }
  };

  const mark = async (contact, outcome, { advance = false, awaySeconds, detectedBy } = {}) => {
    const open = liveRef.current[contact.id];
    if (!open) return;
    setBusy(contact.id);
    setError("");
    stopPolling(contact.id);
    stopWatching(contact.id);
    if (open.dialer === "plivo") plivoRef.current?.hangup();
    try {
      // The handset's own timing beats the wall clock when we have it.
      const seconds = Math.round(awaySeconds ?? (Date.now() - open.startedAt) / 1000);
      const result = await api.markCallingCrmOutcome(open.callId, outcome, seconds, { awaySeconds, detectedBy });
      clearLive(contact.id);
      if (outcome === "no_answer") reportFollowUp(result.followUp, contact);
      else flash(`${prettyPhone(contact.phone)} marked as picked up.`);
      await load();
      if (advance) setModeIndex((at) => at + 1);
      if (expanded === contact.id) openHistory(contact.id, true);
    } catch (e) {
      setError(e.message);
      await load().catch(() => {});
    } finally {
      setBusy("");
    }
  };

  const discard = async (contact) => {
    const open = liveRef.current[contact.id];
    if (!open) return;
    setBusy(contact.id);
    stopPolling(contact.id);
    stopWatching(contact.id);
    if (open.dialer === "plivo") plivoRef.current?.hangup();
    try {
      await api.markCallingCrmOutcome(open.callId, "cancelled", 0);
      clearLive(contact.id);
      flash("Attempt discarded. No follow-up will be sent.");
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };

  const hangUp = () => plivoRef.current?.hangup();

  /* --------------------------- the list --------------------------- */

  const setContactStatus = async (contact, nextStatus) => {
    try {
      await api.updateCallingCrmContact(contact.id, { status: nextStatus });
      await load();
    } catch (e) { setError(e.message); }
  };

  const saveNotes = async (contact) => {
    const next = noteDrafts[contact.id];
    if (next === undefined || next === contact.notes) return;
    setBusy("note:" + contact.id);
    try {
      await api.updateCallingCrmContact(contact.id, { notes: next });
      setNoteDrafts((d) => { const copy = { ...d }; delete copy[contact.id]; return copy; });
      flash("Notes saved.");
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };

  // Book (or move) a callback. The picker gives a local time; the server keeps UTC.
  const saveSchedule = async (contact, localValue) => {
    setBusy("sched:" + contact.id);
    try {
      await api.updateCallingCrmContact(contact.id, {
        scheduledAt: localValue ? new Date(localValue).toISOString() : null,
        // Booking a callback implies the lead is one — unless they are already closed.
        ...(localValue && ["new", "no_answer"].includes(contact.status) ? { status: "callback" } : {}),
      });
      setScheduleFor(null);
      flash(localValue ? "Callback scheduled." : "Callback cleared.");
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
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
      flash("Settings saved.");
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };

  const editDraft = (patch) => setDraftSettings((current) => ({ ...current, ...patch }));
  const pages = Math.max(1, Math.ceil(total / pageSize));

  // One click to the bot the CRM is built around: the Missed Call block wired to a
  // scheduling employee. An owner should not have to assemble that by hand before
  // the feature does anything.
  const buildFollowUpBot = async () => {
    setBusy("template");
    setError("");
    try {
      const template = TEMPLATES.missedCall;
      const created = await api.createFlow({
        name: template.name, nodes: template.nodes(), edges: template.edges(),
      });
      const saved = await api.saveCallingCrmSettings({
        ...draftSettings, botId: created.id, followUpMode: "flow", followUpEnabled: true,
      });
      setSettings(saved.settings);
      setDraftSettings(saved.settings);
      const config = await api.callingCrmSettings();
      setBots(config.bots || []);
      flash(`"${template.name}" created and selected. Open the builder to activate it on WhatsApp — it cannot send until it is live on a provider.`);
    } catch (e) {
      setError(e.code === "PLAN_FEATURE_REQUIRED"
        ? `${e.message} The follow-up bot uses an AI Scheduling Employee and the Missed Call block, both premium.`
        : e.message);
    } finally { setBusy(""); }
  };

  // One action does the whole join: start the app download, and mint the code the
  // phone pairs with. A phone pairs with a code, never the owner's password — the
  // agent holding the handset should not hold the login to the whole workspace.
  const downloadApp = () => {
    // A link the browser follows, not a script-driven save — the viewer's browser
    // handles the .apk the way it handles any download.
    const a = document.createElement("a");
    a.href = ANDROID_APK_URL;
    a.setAttribute("download", "flowbot-calling.apk");
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const connectDevice = async () => {
    setBusy("pair");
    setError("");
    setCodeCopied(false);
    try {
      const code = await api.callingCrmPairCode();
      // Keep an absolute expiry so the modal can count down second by second.
      setPairing({ code: code.code, expiresAt: Date.now() + (code.expiresInMinutes || 10) * 60000 });
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };

  const copyCode = async () => {
    if (!pairing) return;
    try { await navigator.clipboard.writeText(pairing.code); setCodeCopied(true); }
    catch { /* clipboard blocked; the code is on screen to type */ }
  };

  const startCallMode = () => {
    const first = queue.findIndex((c) => c.status === "new");
    setModeIndex(first >= 0 ? first : 0);
    setModeOn(true);
  };

  /* ------------------------------ render ------------------------------ */

  if (modeOn) return <div className="fbw-page fbc">
    <CallMode
      queue={queue} index={modeIndex} contact={queue[modeIndex] || null}
      live={live} now={now} busy={busy} dialer={dialer} settings={settings} error={error}
      undoIn={undoIn}
      onDial={dial} onMark={mark} onDiscard={discard} onHangUp={hangUp} onUndo={undoVerdict}
      onMove={(step) => setModeIndex((at) => Math.max(0, at + step))}
      onExit={() => { setModeOn(false); load().catch(() => {}); }}/>
    <style>{PAGE_CSS}</style>
  </div>;

  const liveFor = (contact) => {
    const open = live[contact.id];
    if (!open) return null;
    const elapsed = Math.max(0, Math.round((now - open.startedAt) / 1000));
    return <LiveCall
      open={open} elapsed={elapsed}
      autoIn={autoMinutes > 0 && open.dialer !== "plivo" ? autoMinutes * 60 - elapsed : null}
      busy={busy === contact.id}
      undoIn={undoIn[contact.id] ?? 0}
      onMark={(outcome) => mark(contact, outcome)}
      onUndo={() => undoVerdict(contact)}
      onDiscard={() => discard(contact)}
      onHangUp={hangUp}/>;
  };

  const callButton = (contact) => dialer === "plivo"
    ? <button className="fbc-call" onClick={() => dial(contact)}><span aria-hidden>📞</span> Call</button>
    : <a className="fbc-call" href={`tel:${prettyPhone(contact.phone)}`} onClick={() => dial(contact)}>
        <span aria-hidden>📞</span> Call
      </a>;

  // The "Next call" cell: a coloured chip when a callback is set, a quiet "+ Schedule"
  // when it is not, and an inline picker when the agent is editing it.
  const scheduleCell = (contact) => {
    if (scheduleFor === contact.id) {
      const savingSched = busy === "sched:" + contact.id;
      return <div className="fbc-sched-edit" onClick={(e) => e.stopPropagation()}>
        <input type="datetime-local" value={scheduleDraft}
          onChange={(e) => setScheduleDraft(e.target.value)} className="fbc-sched-input"/>
        <div className="fbc-sched-btns">
          <button className="fbc-mini-yes" disabled={savingSched || !scheduleDraft} onClick={() => saveSchedule(contact, scheduleDraft)}>Save</button>
          {contact.scheduled_at && <button className="fbc-mini-no" disabled={savingSched} onClick={() => saveSchedule(contact, null)}>Clear</button>}
          <button className="fbc-mini-x" disabled={savingSched} onClick={() => setScheduleFor(null)}>✕</button>
        </div>
      </div>;
    }
    const sv = scheduleView(contact.scheduled_at, now);
    const open = () => { setScheduleDraft(toLocalInput(contact.scheduled_at)); setScheduleFor(contact.id); };
    if (!sv) return <button className="fbc-sched-add" onClick={(e) => { e.stopPropagation(); open(); }}>+ Schedule</button>;
    const [bg, fg] = SCHEDULE_TONES[sv.tone];
    return <button className="fbc-sched-chip" style={{ background: bg, color: fg }}
      title="Change callback" onClick={(e) => { e.stopPropagation(); open(); }}>
      {sv.tone === "overdue" ? "⚠ " : "📅 "}{sv.text}
    </button>;
  };

  return <div className="fbw-page fbc">
    <div className="fbc-stats">
      <div className="fbc-stat"><b>{Object.values(counts).reduce((sum, n) => sum + n, 0)}</b><span>Total numbers</span></div>
      <button className={"fbc-stat fbc-stat-btn" + (dueCount ? " due" : "") + (view === "due" ? " on" : "")}
        onClick={() => { setPage(1); setView(view === "due" ? "" : "due"); }}
        title={dueCount ? "Show callbacks that are due now" : "No callbacks due"}>
        <b>{dueCount}</b><span>Callbacks due{view === "due" ? " · showing" : ""}</span>
      </button>
      <div className="fbc-stat"><b>{counts.answered || 0}</b><span>Picked up</span></div>
      <div className="fbc-stat"><b>{counts.no_answer || 0}</b><span>No answer</span></div>
    </div>

    <div className="fbc-phone">
      <div className="fbc-phone-copy">
        <b>☏ Call from your phone</b>
        <small>
          On a handset the dialler is the real thing — a proper cellular call — and afterwards the app reads
          Android's own call log, so whether they picked up is a fact rather than a guess. Everything it records
          lands right here, in this table.
        </small>
      </div>
      <div className="fbc-phone-actions">
        <button className="fbw-primary" disabled={busy === "pair"} onClick={connectDevice}>
          {busy === "pair" ? "Starting…" : "📱 Connect a device"}
        </button>
      </div>
    </div>

    {pairing && (() => {
      const left = Math.max(0, Math.round((pairing.expiresAt - now) / 1000));
      const expired = left <= 0;
      return <div className="fbc-modal-back" role="dialog" aria-modal="true" aria-label="Connect a phone"
        onClick={(e) => { if (e.target === e.currentTarget) setPairing(null); }}>
        <div className="fbc-modal">
          <div className="fbc-modal-head">
            <div><b>Connect your phone</b><small>Three quick steps — about a minute.</small></div>
            <button className="fbc-modal-x" aria-label="Close" onClick={() => setPairing(null)}>✕</button>
          </div>

          <div className="fbc-cstep">
            <span className="fbc-cnum">1</span>
            <div className="fbc-cbody">
              <b>Get the app on the phone</b>
              <p>Open this page on the phone and tap Download, or send yourself the link.</p>
              <div className="fbc-cactions">
                <button className="fbw-primary" onClick={downloadApp}>↓ Download app</button>
                <button className="fbw-secondary" onClick={async () => {
                  try { await navigator.clipboard.writeText(ANDROID_APK_URL); flash("Download link copied."); } catch { setError("Could not copy the link."); }
                }}>Copy link</button>
              </div>
              <p className="fbc-cmini">Open the downloaded file and allow “install unknown apps” if the phone asks.</p>
            </div>
          </div>

          <div className="fbc-cstep">
            <span className="fbc-cnum">2</span>
            <div className="fbc-cbody">
              <b>Allow Call logs &amp; Phone</b>
              <p>The app asks once, in Android’s own box. Call-log access is how it knows whether a call was
                answered — nothing is read until you tap Allow.</p>
            </div>
          </div>

          <div className="fbc-cstep">
            <span className="fbc-cnum">3</span>
            <div className="fbc-cbody">
              <b>Enter this code in the app</b>
              <button className={"fbc-bigcode" + (expired ? " spent" : "")} onClick={copyCode} disabled={expired}
                title={expired ? "" : "Tap to copy"}>
                {expired ? "— — —" : pairing.code.replace(/(\d{3})(\d{3})/, "$1 $2")}
              </button>
              {!expired && <p className="fbc-cmini">
                {codeCopied ? "✓ Copied — " : "Tap the code to copy · "}
                expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} · works once · no password on the phone.
              </p>}
              {expired && <div className="fbc-cactions">
                <span className="fbc-cmini" style={{ color: "#a63227" }}>This code expired.</span>
                <button className="fbw-primary" disabled={busy === "pair"} onClick={connectDevice}>Get a new code</button>
              </div>}
            </div>
          </div>

          <button className="fbw-secondary fbc-modal-done" onClick={() => setPairing(null)}>Done</button>
        </div>
      </div>;
    })()}

    {!!queue.length && <button className="fbc-start" onClick={startCallMode}>
      <span className="fbc-start-icon" aria-hidden>📞</span>
      <span className="fbc-start-copy">
        <b>Start calling</b>
        <small>{queue.length} {queue.length === 1 ? "number" : "numbers"} to work through, one at a time</small>
      </span>
      <span aria-hidden>→</span>
    </button>}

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
        {settingsOpen ? "Hide settings" : "⚙ Settings"}
      </button>
      <input ref={fileInput} type="file" accept=".xlsx,.csv,text/csv" style={{ display: "none" }}
        onChange={(e) => importFile(e.target.files?.[0])}/>
    </div>

    {!loading && !followUpReady && <div className="fbc-warn">
      <b>Missed-call follow-ups are not being sent yet.</b>
      <span>{!settings?.followUpEnabled
        ? "Follow-up messages are switched off in Settings."
        : !settings?.botId
          ? "Pick which of your WhatsApp bots should send them in Settings."
          : settings?.followUpMode === "flow" && !sendingBot?.canRunMissedCall
            ? `"${sendingBot?.name}" has no Missed Call block, so an unanswered call has nowhere to go in its flow.`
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
        {[["phone", "Phone number", "e.g. 98765 43210 or +1 415 555 0123"],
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
        A number without a country code is dialled with {settings?.defaultCountryCode || "+91"}, which you can change in Settings.
      </p>
    </section>}

    {settingsOpen && draftSettings && <section style={{ ...card, marginBottom: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 850 }}>How calls are placed</div>
      <p style={{ fontSize: 11, color: "#78877d", lineHeight: 1.7, margin: "6px 0 14px" }}>
        On a phone, a tel: link is already a real cellular call and costs nothing. On a laptop the operating
        system decides which app takes a tel: link — often the wrong one, or none — so browser calling places
        the call from this page instead.
      </p>

      <div className="fbc-choice">
        {[["browser", "Phone dialler (tel:)", "Free. On a phone this opens the handset dialler and places a real cellular call. On a laptop it depends on what the machine has installed. You mark Picked up / No answer yourself, and anything left unmarked becomes \"no answer\" on its own."],
          ["plivo", "Browser calling via Plivo", "₹0.25/min on Plivo's browser rate. Places the call from this page, works the same on a laptop as on a phone, and the phone network reports whether the lead picked up — so the follow-up needs no tap at all."]].map(([key, title, blurb]) =>
          <label key={key} className={"fbc-choice-card" + (draftSettings.dialer === key ? " on" : "")}>
            <input type="radio" name="fbc-dialer" checked={draftSettings.dialer === key}
              onChange={() => editDraft({ dialer: key })}/>
            <span><b>{title}</b><small>{blurb}</small></span>
          </label>)}
      </div>

      {draftSettings.dialer === "browser" && <div style={{ marginTop: 15 }}>
        <label className="fbc-switch">
          <input type="checkbox" checked={draftSettings.detectByReturn}
            onChange={(e) => editDraft({ detectByReturn: e.target.checked })}/>
          <span>Work out the outcome from how long the call lasted</span>
        </label>
        <p style={{ fontSize: 10.5, color: "#87938a", margin: "7px 0 0", lineHeight: 1.7 }}>
          No browser can read your phone's call state, so this times the call instead: tapping Call hands this
          page to the dialler, and however long it takes to come back is how long the call ran. Short means
          nobody picked up. Long means somebody did. Anything in between asks you, and every automatic reading
          can be undone before it is recorded.
        </p>
        {draftSettings.detectByReturn && <div className="fbc-form" style={{ marginTop: 13 }}>
          <label><span>Back within this → no answer</span>
            <select value={draftSettings.noAnswerUnderSeconds}
              onChange={(e) => editDraft({ noAnswerUnderSeconds: Number(e.target.value) })} style={field}>
              {[10, 15, 20, 25, 30].map((n) => <option key={n} value={n}>{n} seconds</option>)}
            </select>
          </label>
          <label><span>Back after this → picked up</span>
            <select value={draftSettings.answeredOverSeconds}
              onChange={(e) => editDraft({ answeredOverSeconds: Number(e.target.value) })} style={field}>
              {[30, 45, 60, 90, 120].map((n) => <option key={n} value={n}>{n} seconds</option>)}
            </select>
          </label>
        </div>}
        {draftSettings.detectByReturn && draftSettings.answeredOverSeconds <= draftSettings.noAnswerUnderSeconds &&
          <p style={{ fontSize: 10.5, color: "#a63227", margin: "8px 0 0" }}>
            The second number has to be larger than the first, or nothing would ever be ambiguous.
          </p>}
      </div>}

      {draftSettings.dialer === "plivo" && <div className="fbc-warn" style={{ marginTop: 14 }}>
        <b>Plivo needs an India-region account with approved KYC and a rented Indian number.</b>
        <span>
          Only a business registered in India can place domestic calls, both legs must start and end in India,
          and the caller ID has to be a number you rent from Plivo (about ₹200/month). Create an application in
          the Plivo console whose <b>Answer URL</b> is <code>{typeof window !== "undefined" ? window.location.origin : ""}/api/calling-crm/voice/answer</code> (POST),
          then paste its App ID and your endpoint below.
        </span>
      </div>}

      {draftSettings.dialer === "plivo" && <div className="fbc-form" style={{ marginTop: 14 }}>
        <label><span>Plivo Auth ID</span>
          <input value={draftSettings.plivoAuthId} onChange={(e) => editDraft({ plivoAuthId: e.target.value })}
            placeholder="MAXXXXXXXXXXXXXXXXXX" style={field}/>
        </label>
        <label><span>Plivo Auth Token</span>
          <input type="password" autoComplete="new-password" value={draftSettings.plivoAuthToken || ""}
            onChange={(e) => editDraft({ plivoAuthToken: e.target.value })}
            placeholder={draftSettings.plivoAuthTokenSet ? "•••••••• saved — type to replace" : "Your Plivo auth token"} style={field}/>
        </label>
        <label><span>Application ID</span>
          <input value={draftSettings.plivoAppId} onChange={(e) => editDraft({ plivoAppId: e.target.value })}
            placeholder="The app whose Answer URL points here" style={field}/>
        </label>
        <label><span>Endpoint username</span>
          <input value={draftSettings.plivoEndpoint} onChange={(e) => editDraft({ plivoEndpoint: e.target.value })}
            placeholder="e.g. desk1" style={field}/>
        </label>
        <label><span>Caller ID (your Plivo number)</span>
          <input value={draftSettings.plivoCallerId} onChange={(e) => editDraft({ plivoCallerId: e.target.value })}
            placeholder="912248971234" style={field}/>
        </label>
        <label><span>Ring for</span>
          <select value={draftSettings.ringSeconds} onChange={(e) => editDraft({ ringSeconds: Number(e.target.value) })} style={field}>
            {[15, 20, 25, 30, 40, 60].map((s) => <option key={s} value={s}>{s} seconds</option>)}
          </select>
        </label>
      </div>}

      <hr style={{ border: 0, borderTop: "1px solid #eef2ef", margin: "20px 0 16px" }}/>

      <div style={{ fontSize: 13, fontWeight: 850 }}>Missed-call follow-up</div>
      <p style={{ fontSize: 11, color: "#78877d", lineHeight: 1.7, margin: "6px 0 14px" }}>
        When a call goes unanswered, this is the message that reaches the number — sent from one of your own
        WhatsApp bots, so the reply arrives in your Inbox like any other conversation.
      </p>

      <label className="fbc-switch">
        <input type="checkbox" checked={draftSettings.followUpEnabled}
          onChange={(e) => editDraft({ followUpEnabled: e.target.checked })}/>
        <span>Reach out on WhatsApp when a call is not answered</span>
      </label>

      {draftSettings.followUpEnabled && <div className="fbc-choice" style={{ marginTop: 14 }}>
        {[["message", "Send one fixed message", "The sentence you write below, the same every time. Nothing to build — it works as soon as you pick a bot."],
          ["flow", "Run my bot's flow", "The lead enters the chosen bot's flow with their name and number already in scope. An AI Employee needs nothing else — it opens the conversation itself and can book a time. Add a Missed Call block only if you want to script the first line."]].map(([key, title, blurb]) =>
          <label key={key} className={"fbc-choice-card" + (draftSettings.followUpMode === key ? " on" : "")}>
            <input type="radio" name="fbc-followup-mode" checked={draftSettings.followUpMode === key}
              onChange={() => editDraft({ followUpMode: key })}/>
            <span>
              <b>{title}{key === "flow" && <em className="fbc-premium">PREMIUM</em>}</b>
              <small>{blurb}</small>
            </span>
          </label>)}
      </div>}

      {draftSettings.followUpEnabled && draftSettings.followUpMode === "flow" && !draftSettings.botId && <div className="fbc-warn" style={{ marginTop: 13 }}>
        <b>No bot picked yet — or start from the ready-made one.</b>
        <span>
          "{TEMPLATES.missedCall.name}" is built for exactly this: the Missed Call block wired straight into an
          AI Scheduling Employee that checks the diary and books a callback. Create it and it is selected here
          immediately; you only have to activate it on WhatsApp.
        </span>
        <button className="fbw-primary" disabled={busy === "template"} onClick={buildFollowUpBot}>
          {busy === "template" ? "Creating…" : "✨ Create the follow-up bot"}
        </button>
      </div>}

      {draftSettings.followUpEnabled && draftSettings.followUpMode === "flow" && !!draftSettings.botId
        && !bots.find((bot) => bot.id === draftSettings.botId)?.canRunMissedCall && <div className="fbc-warn" style={{ marginTop: 13 }}>
        <b>"{bots.find((bot) => bot.id === draftSettings.botId)?.name}" has nowhere for a missed call to land.</b>
        <span>
          Give it either a <b>Missed Call</b> block (under Leads &amp; Forms) to script the opening, or an
          <b> AI Employee</b>, which handles an unanswered call on its own and writes the message itself —
          no block needed. Or start from the ready-made bot instead.
        </span>
        <button className="fbw-secondary" onClick={() => { window.location.hash = "builder"; window.location.reload(); }}>
          Open builder →
        </button>
        <button className="fbw-primary" disabled={busy === "template"} onClick={buildFollowUpBot}>
          {busy === "template" ? "Creating…" : "✨ Create the follow-up bot"}
        </button>
      </div>}

      <div className="fbc-form" style={{ marginTop: 14 }}>
        <label><span>Send from this bot</span>
          <select value={draftSettings.botId || ""} onChange={(e) => editDraft({ botId: e.target.value })} style={field}>
            <option value="">— choose a bot —</option>
            {bots.map((bot) => <option key={bot.id} value={bot.id}>
              {bot.name} · {bot.provider}{bot.active ? "" : " (not active)"}
              {draftSettings.followUpMode === "flow" && !bot.canRunMissedCall ? " — no Missed Call block" : ""}
            </option>)}
          </select>
        </label>
        {draftSettings.dialer !== "plivo" && <label><span>Mark unanswered after</span>
          <select value={draftSettings.autoNoAnswerMinutes} onChange={(e) => editDraft({ autoNoAnswerMinutes: Number(e.target.value) })} style={field}>
            {[1, 2, 3, 5, 10, 15, 30].map((minutes) => <option key={minutes} value={minutes}>{minutes} minute{minutes === 1 ? "" : "s"}</option>)}
            <option value={0}>Never — I will always mark it myself</option>
          </select>
        </label>}
        <label><span>Default country code</span>
          <input value={draftSettings.defaultCountryCode}
            onChange={(e) => editDraft({ defaultCountryCode: e.target.value })} placeholder="+91" style={field}/>
        </label>
      </div>

      {draftSettings.followUpMode !== "flow" && <><label style={{ display: "block", marginTop: 15 }}>
        <span style={{ display: "block", fontSize: 11, fontWeight: 750, marginBottom: 6 }}>Message</span>
        <textarea rows={4} value={draftSettings.messageTemplate}
          onChange={(e) => editDraft({ messageTemplate: e.target.value })} style={{ ...field, resize: "vertical" }}/>
      </label>
      <p style={{ fontSize: 10.5, color: "#87938a", margin: "7px 0 0", lineHeight: 1.7 }}>
        Use <code>{"{{name}}"}</code>, <code>{"{{company}}"}</code>, <code>{"{{city}}"}</code>, <code>{"{{phone}}"}</code> and <code>{"{{bot}}"}</code> to
        fill in each contact's details. Write it in whatever language your customers read.
      </p></>}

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

    {/* Narrow screens get cards; a nine-column table is unreadable on a phone. */}
    {narrow ? <div className="fbc-cards">
      {loading && <div className="fbw-empty">Loading your calling list…</div>}
      {!loading && !contacts.length && <div className="fbw-empty">
        {search || status ? "No numbers match this filter."
          : "No numbers yet. Import an Excel sheet with a Phone column, or add one number by hand."}
      </div>}
      {contacts.map((contact) => <div className={"fbc-card" + (live[contact.id] ? " on" : "")} key={contact.id}>
        <div className="fbc-card-head">
          <div>
            <b>{contact.name || "No name"}</b>
            <small>{prettyPhone(contact.phone)}</small>
          </div>
          <select className="fbc-status-select" value={contact.status}
            onChange={(e) => setContactStatus(contact, e.target.value)} aria-label="Change status"
            style={{ background: (STATUS_TONES[contact.status] || STATUS_TONES.new)[0],
                     color: (STATUS_TONES[contact.status] || STATUS_TONES.new)[1] }}>
            {(data?.statuses || Object.keys(STATUS_LABELS)).map((key) =>
              <option key={key} value={key}>{STATUS_LABELS[key] || key}</option>)}
          </select>
        </div>
        {(contact.company || contact.city) && <div className="fbc-card-sub">
          {[contact.company, contact.city].filter(Boolean).join(" · ")}
        </div>}
        <div className="fbc-card-meta">
          {contact.attempts || 0} {contact.attempts === 1 ? "try" : "tries"} · last {whenever(contact.last_called_at)}
          {contact.follow_up_status === "sent" && <span className="fbc-follow fbc-follow-sent">WhatsApp sent</span>}
          {contact.follow_up_status === "failed" && <span className="fbc-follow fbc-follow-failed">WhatsApp failed</span>}
        </div>
        <div className="fbc-card-sched">{scheduleCell(contact)}</div>
        {(contact.notes || "").trim() && <div className="fbc-card-note">📝 {contact.notes}</div>}
        <div className="fbc-card-actions">
          {live[contact.id] ? liveFor(contact) : callButton(contact)}
          <button className="fbc-trash" disabled={busy === contact.id} title="Remove from list" onClick={() => remove(contact)}>🗑</button>
        </div>
      </div>)}
    </div> : <div className="fbc-table-wrap">
      <table className="fbc-table">
        <thead><tr>
          <th>Contact</th><th>Company · City</th><th>Status</th><th>Next call</th>
          <th>Activity</th><th>Notes</th><th>Call</th><th/>
        </tr></thead>
        <tbody>
          {loading && <tr><td colSpan={8} style={{ padding: 26, textAlign: "center", color: "#89958d" }}>Loading your calling list…</td></tr>}
          {!loading && !contacts.length && <tr><td colSpan={8} style={{ padding: 0 }}>
            <div className="fbw-empty" style={{ padding: 34 }}>
              {view === "due" ? "No callbacks are due right now."
                : search || status
                  ? "No numbers match this filter."
                  : "No numbers yet. Import an Excel sheet with a Phone column, or add one number by hand."}
            </div>
          </td></tr>}
          {contacts.map((contact) => {
            const note = (contact.notes || "").trim();
            return <React.Fragment key={contact.id}>
            <tr className={live[contact.id] ? "fbc-row fbc-row-live" : "fbc-row"}>
              <td>
                <button className="fbc-link" onClick={() => openHistory(contact.id)} title="Open details & history">
                  {contact.name || <span style={{ color: "#9aa59d" }}>No name</span>}
                </button>
                <div className="fbc-sub" style={{ fontVariantNumeric: "tabular-nums" }}>{prettyPhone(contact.phone)}</div>
              </td>
              <td>
                <div>{contact.company || "—"}</div>
                {contact.city && <div className="fbc-sub">{contact.city}</div>}
              </td>
              <td>
                <select className="fbc-status-select" value={contact.status}
                  onChange={(e) => setContactStatus(contact, e.target.value)} aria-label="Change status"
                  style={{ background: (STATUS_TONES[contact.status] || STATUS_TONES.new)[0],
                           color: (STATUS_TONES[contact.status] || STATUS_TONES.new)[1] }}>
                  {(data?.statuses || Object.keys(STATUS_LABELS)).map((key) =>
                    <option key={key} value={key}>{STATUS_LABELS[key] || key}</option>)}
                </select>
              </td>
              <td>{scheduleCell(contact)}</td>
              <td className="fbc-sub" style={{ whiteSpace: "nowrap" }}>
                {contact.attempts ? `${contact.attempts} ${contact.attempts === 1 ? "try" : "tries"}` : "Not called"}
                {contact.last_called_at && <div>last {whenever(contact.last_called_at)}</div>}
              </td>
              <td>
                <button className="fbc-note-cell" onClick={() => openHistory(contact.id)}
                  title={note || "Add a note"}>
                  {note ? <span className="fbc-note-text">{note}</span> : <span className="fbc-note-add">+ note</span>}
                </button>
              </td>
              <td>{live[contact.id] ? liveFor(contact) : callButton(contact)}</td>
              <td>
                <button className="fbc-trash" disabled={busy === contact.id} title="Remove from list" onClick={() => remove(contact)}>🗑</button>
              </td>
            </tr>
            {expanded === contact.id && <tr className="fbc-detail"><td colSpan={8}>
              <div className="fbc-detail-grid">
                <div>
                  <b>Call history</b>
                  {!(history[contact.id] || []).length && <p>No completed calls yet.</p>}
                  {(history[contact.id] || []).map((call) => <div className="fbc-history-row" key={call.id}>
                    <span className="fbc-history-when">{whenever(call.dialed_at)}</span>
                    <span>{outcomeLabel(call.outcome)}{call.duration_seconds ? ` · ${clock(call.duration_seconds)}` : ""}</span>
                    {call.away_seconds != null && <span style={{ color: "#9aa59d" }}>handset away {clock(call.away_seconds)}</span>}
                    <span style={{ color: "#89958d" }}>{resolverLabel(call.resolved_by)}</span>
                    <span className={"fbc-follow fbc-follow-" + call.follow_up_status}>
                      {{ sent: "WhatsApp sent", failed: "WhatsApp failed", skipped: "Follow-up off", none: "" }[call.follow_up_status] || ""}
                    </span>
                    {call.follow_up_error && <span className="fbc-history-error">{call.follow_up_error}</span>}
                    {call.follow_up_text && <span className="fbc-history-text">“{call.follow_up_text}”</span>}
                  </div>)}
                </div>
                <div>
                  <b>Notes</b>
                  <textarea className="fbc-note-edit" rows={4}
                    value={noteDrafts[contact.id] ?? contact.notes ?? ""}
                    placeholder="What was said, what they wanted, what to do next…"
                    onChange={(e) => setNoteDrafts((d) => ({ ...d, [contact.id]: e.target.value }))}/>
                  <div className="fbc-note-actions">
                    <button className="fbw-primary" disabled={busy === "note:" + contact.id || (noteDrafts[contact.id] ?? contact.notes) === contact.notes}
                      onClick={() => saveNotes(contact)}>
                      {busy === "note:" + contact.id ? "Saving…" : "Save notes"}
                    </button>
                    <span className="fbc-detail-email">{contact.email || "No email on file"}</span>
                  </div>
                </div>
              </div>
            </td></tr>}
          </React.Fragment>; })}
        </tbody>
      </table>
    </div>}

    {total > pageSize && <div className="fbc-pager">
      <span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total.toLocaleString()}</span>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="fbw-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Previous</button>
        <button className="fbw-secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next →</button>
      </div>
    </div>}

    <style>{PAGE_CSS}</style>
  </div>;
}

const PAGE_CSS = `
.fbc .fbc-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-bottom:14px}
.fbc .fbc-stat{background:#fff;border:1px solid #e5ebe6;border-radius:12px;padding:14px 16px}
.fbc .fbc-stat b{display:block;font-size:23px;font-weight:850;color:#17301f;line-height:1.1}
.fbc .fbc-stat span{display:block;font-size:10px;color:#87938a;margin-top:5px}
.fbc .fbc-stat-btn{font:inherit;text-align:left;cursor:pointer}
.fbc .fbc-stat-btn.due{border-color:#f0c9a3;background:#fff8f0}
.fbc .fbc-stat-btn.due b{color:#9a5a12}
.fbc .fbc-stat-btn.on{border-color:#9a5a12;box-shadow:0 0 0 1px #9a5a1255}
.fbc .fbc-sub{font-size:10px;color:#8b968e;margin-top:3px}
.fbc .fbc-sched-add{border:1px dashed #cfe0d4;background:none;border-radius:8px;padding:5px 9px;font:inherit;font-size:10.5px;color:#6a8575;cursor:pointer;white-space:nowrap}
.fbc .fbc-sched-add:hover{border-color:#0b7650;color:#0b7650}
.fbc .fbc-sched-chip{border:0;border-radius:20px;padding:5px 10px;font:inherit;font-size:10.5px;font-weight:800;cursor:pointer;white-space:nowrap}
.fbc .fbc-sched-edit{display:flex;flex-direction:column;gap:6px;min-width:168px}
.fbc .fbc-sched-input{border:1px solid #cfe0d4;border-radius:8px;padding:5px 7px;font:inherit;font-size:11px;color:#24382b}
.fbc .fbc-sched-btns{display:flex;gap:5px}
.fbc .fbc-sched-btns button{border:0;border-radius:7px;font:inherit;font-size:10.5px;font-weight:800;padding:5px 9px;cursor:pointer}
.fbc .fbc-mini-yes{background:#dff3e6;color:#13693d}
.fbc .fbc-mini-no{background:#fde9d6;color:#99530c}
.fbc .fbc-mini-x{background:#f1f3f1;color:#6b776f}
.fbc .fbc-note-cell{display:block;max-width:190px;border:0;background:none;padding:4px 6px;border-radius:7px;font:inherit;text-align:left;cursor:pointer}
.fbc .fbc-note-cell:hover{background:#f3f7f4}
.fbc .fbc-note-text{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:10.5px;color:#5e6f64;line-height:1.5}
.fbc .fbc-note-add{font-size:10.5px;color:#9aa59d}
.fbc .fbc-note-edit{width:100%;box-sizing:border-box;border:1px solid #dce5df;border-radius:9px;padding:9px 11px;font:12px/1.6 inherit;color:#24382b;resize:vertical}
.fbc .fbc-note-actions{display:flex;align-items:center;gap:12px;margin-top:9px}
.fbc .fbc-detail-email{font-size:10.5px;color:#8b968e}
.fbc .fbc-card-sched{margin-top:9px}
.fbc .fbc-card-note{margin-top:9px;padding:9px 11px;background:#f7faf8;border-radius:9px;font-size:11px;color:#5e6f64;line-height:1.55}
.fbc .fbc-start{display:flex;align-items:center;gap:14px;width:100%;margin-bottom:14px;padding:16px 18px;border:0;border-radius:14px;cursor:pointer;text-align:left;color:#fff;background:linear-gradient(135deg,#0b7650,#17a06b);box-shadow:0 8px 22px rgba(11,118,80,.22);font:inherit}
.fbc .fbc-start:hover{background:linear-gradient(135deg,#09663f,#139a63)}
.fbc .fbc-start-icon{display:grid;place-items:center;width:40px;height:40px;flex:0 0 40px;border-radius:12px;background:rgba(255,255,255,.18);font-size:19px}
.fbc .fbc-start-copy{flex:1;min-width:0}
.fbc .fbc-start-copy b{display:block;font-size:14px;font-weight:850}
.fbc .fbc-start-copy small{display:block;font-size:11px;opacity:.85;margin-top:3px}
.fbc .fbc-bar{display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin-bottom:14px}
.fbc .fbc-phone{display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:14px;padding:15px 18px;border:1px solid #e0e8e2;border-radius:13px;background:#fbfdfc}
.fbc .fbc-phone-copy{flex:1 1 320px;min-width:0}
.fbc .fbc-phone-copy b{display:block;font-size:12.5px;color:#17301f}
.fbc .fbc-phone-copy small{display:block;font-size:11px;color:#78877d;line-height:1.65;margin-top:5px}
.fbc .fbc-phone-actions{display:flex;gap:8px;flex-wrap:wrap}
.fbc .fbc-phone-actions a{text-decoration:none;display:inline-flex;align-items:center}
.fbc .fbc-modal-back{position:fixed;inset:0;z-index:10000;background:rgba(15,32,22,.5);display:grid;place-items:center;padding:16px}
.fbc .fbc-modal{width:min(440px,100%);max-height:92vh;overflow-y:auto;background:#fff;border-radius:18px;padding:20px;box-shadow:0 24px 70px rgba(10,30,18,.3)}
.fbc .fbc-modal-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:16px}
.fbc .fbc-modal-head b{display:block;font-size:17px;font-weight:850;color:#17301f}
.fbc .fbc-modal-head small{display:block;font-size:11px;color:#78877d;margin-top:3px}
.fbc .fbc-modal-x{border:0;background:#f1f4f1;width:30px;height:30px;border-radius:9px;font-size:13px;color:#5d6d63;cursor:pointer;flex:0 0 30px}
.fbc .fbc-cstep{display:flex;gap:13px;padding:13px 0;border-top:1px solid #eef2ef}
.fbc .fbc-cstep:first-of-type{border-top:0}
.fbc .fbc-cnum{flex:0 0 26px;width:26px;height:26px;border-radius:50%;display:grid;place-items:center;background:#0b7650;color:#fff;font-size:13px;font-weight:850}
.fbc .fbc-cbody{min-width:0;flex:1}
.fbc .fbc-cbody b{display:block;font-size:13px;color:#17301f}
.fbc .fbc-cbody p{font-size:11.5px;color:#64756a;line-height:1.6;margin:5px 0 0}
.fbc .fbc-cmini{font-size:10.5px !important;color:#8b968e !important}
.fbc .fbc-cactions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}
.fbc .fbc-bigcode{display:block;width:100%;margin-top:10px;padding:14px;border:2px dashed #bfe3cd;border-radius:12px;background:#f3fbf6;font:inherit;font-size:30px;font-weight:850;letter-spacing:7px;color:#0b6e4a;text-align:center;font-variant-numeric:tabular-nums;cursor:pointer}
.fbc .fbc-bigcode:hover:not(:disabled){background:#e9f7ef;border-color:#0b7650}
.fbc .fbc-bigcode.spent{color:#9aa59d;border-color:#e0e5e1;background:#f6f7f6;letter-spacing:4px;cursor:default}
.fbc .fbc-modal-done{width:100%;margin-top:16px}
.fbc .fbc-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px}
.fbc .fbc-form label{min-width:0}
.fbc .fbc-form label>span{display:block;font-size:11px;font-weight:750;margin-bottom:6px}
.fbc .fbc-switch{display:flex;align-items:center;gap:9px;font-size:11.5px;font-weight:700;color:#31583d}
.fbc .fbc-switch input{width:16px;height:16px;accent-color:#0b7650}
.fbc .fbc-choice{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:11px}
.fbc .fbc-choice-card{display:flex;gap:10px;align-items:flex-start;padding:13px 14px;border:1px solid #e0e8e2;border-radius:12px;cursor:pointer;background:#fcfdfc}
.fbc .fbc-choice-card.on{border-color:#0b7650;background:#f3fbf6;box-shadow:0 0 0 1px #0b765033}
.fbc .fbc-choice-card input{margin-top:2px;accent-color:#0b7650;width:15px;height:15px;flex:0 0 15px}
.fbc .fbc-choice-card b{display:block;font-size:12px;color:#17301f}
.fbc .fbc-choice-card small{display:block;font-size:10.5px;color:#78877d;line-height:1.6;margin-top:4px}
.fbc .fbc-premium{margin-left:7px;font-style:normal;font-size:8px;font-weight:850;letter-spacing:.7px;color:#8a5a12;background:#fdf1e3;border-radius:20px;padding:3px 6px;vertical-align:middle}
.fbc .fbc-error{margin-bottom:12px;padding:12px 14px;border-radius:10px;background:#fff1f0;border:1px solid #f5d2ce;color:#a12c24;font-size:11px;line-height:1.6}
.fbc .fbc-notice{margin-bottom:12px;padding:12px 14px;border-radius:10px;background:#eef6f0;border:1px solid #dceade;color:#285b3c;font-size:11px;line-height:1.6}
.fbc .fbc-warn{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px;padding:13px 15px;border-radius:11px;background:#fffaf0;border:1px solid #f0dfb8}
.fbc .fbc-warn b{font-size:11.5px;color:#8a5a12;flex-basis:100%}
.fbc .fbc-warn span{font-size:11px;color:#8a7352;line-height:1.65;flex:1 1 320px}
.fbc .fbc-warn code{background:#fff;border:1px solid #eadcbc;border-radius:4px;padding:1px 4px;font-size:10px;overflow-wrap:anywhere}
.fbc .fbc-table-wrap{overflow-x:auto;background:#fff;border:1px solid #e6ece7;border-radius:13px}
.fbc .fbc-table{width:100%;border-collapse:collapse;font-size:11px;min-width:940px}
.fbc .fbc-table th{text-align:left;padding:11px 12px;border-bottom:1px solid #e8eee9;color:#87938a;font-size:9.5px;font-weight:850;letter-spacing:.6px;text-transform:uppercase;white-space:nowrap}
.fbc .fbc-table td{padding:10px 12px;border-bottom:1px solid #f0f3f0;vertical-align:top;color:#33493b}
.fbc .fbc-row:hover>td{background:#fafcfa}
.fbc .fbc-row-live>td{background:#f4fbf7}
.fbc .fbc-link{border:0;background:none;padding:0;font:inherit;font-weight:750;color:#176b46;cursor:pointer;text-align:left}
.fbc .fbc-link:hover{text-decoration:underline}
.fbc .fbc-status-select{border:1px solid #e4ebe6;border-radius:20px;font:inherit;font-size:10px;font-weight:800;padding:5px 7px;max-width:134px;cursor:pointer}
.fbc .fbc-call{display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border:0;border-radius:9px;background:#0b7650;color:#fff;font:inherit;font-size:11px;font-weight:800;text-decoration:none;white-space:nowrap;cursor:pointer}
.fbc .fbc-call:hover{background:#09663f}
.fbc .fbc-live{display:flex;flex-direction:column;gap:7px;min-width:210px}
.fbc .fbc-live-time{display:flex;align-items:center;gap:7px;font-size:11px;font-weight:850;color:#0b6e4a;font-variant-numeric:tabular-nums}
.fbc .fbc-dot{width:8px;height:8px;flex:0 0 8px;border-radius:50%;background:#16a34a;animation:fbc-pulse 1.1s ease-in-out infinite}
@keyframes fbc-pulse{0%,100%{opacity:.35;transform:scale(.85)}50%{opacity:1;transform:scale(1.15)}}
.fbc .fbc-live-actions{display:flex;gap:6px;flex-wrap:wrap}
.fbc .fbc-live-actions button{border:0;border-radius:8px;font:inherit;font-size:10.5px;font-weight:800;padding:7px 10px;cursor:pointer}
.fbc .fbc-live-actions button:disabled{opacity:.55;cursor:default}
.fbc .fbc-yes{background:#dff3e6;color:#13693d}
.fbc .fbc-yes:hover:not(:disabled){background:#cdebd8}
.fbc .fbc-no{background:#fde9d6;color:#99530c}
.fbc .fbc-no:hover:not(:disabled){background:#f9ddc2}
.fbc .fbc-drop{background:#f1f3f1;color:#6b776f}
.fbc .fbc-auto{font-size:9.5px;color:#87938a;line-height:1.5;max-width:240px}
.fbc .fbc-verdict{gap:6px}
.fbc .fbc-verdict-head{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:850;font-variant-numeric:tabular-nums}
.fbc .fbc-verdict-head.yes{color:#13693d}
.fbc .fbc-verdict-head.no{color:#99530c}
.fbc .fbc-verdict-head span{display:grid;place-items:center;width:18px;height:18px;border-radius:50%;font-size:10px;color:#fff}
.fbc .fbc-verdict-head.yes span{background:#16a34a}
.fbc .fbc-verdict-head.no span{background:#d97706}
.fbc .fbc-verdict .fbc-drop{white-space:normal;text-align:left;line-height:1.4}
.fbc .fbc-live-big .fbc-verdict-head{justify-content:center;font-size:17px}
.fbc .fbc-live-big .fbc-verdict-head span{width:24px;height:24px;font-size:13px}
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

/* ----- phone: cards instead of a table ----- */
.fbc .fbc-cards{display:grid;gap:10px}
.fbc .fbc-card{background:#fff;border:1px solid #e6ece7;border-radius:13px;padding:14px}
.fbc .fbc-card.on{border-color:#bfe3cd;background:#f7fcf9}
.fbc .fbc-card-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
.fbc .fbc-card-head b{display:block;font-size:14px;font-weight:800;color:#17301f}
.fbc .fbc-card-head small{display:block;font-size:13px;color:#4d6355;margin-top:3px;font-variant-numeric:tabular-nums}
.fbc .fbc-card-sub{font-size:11.5px;color:#78867d;margin-top:7px}
.fbc .fbc-card-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:10.5px;color:#8d988f;margin-top:8px}
.fbc .fbc-card-actions{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:12px}
.fbc .fbc-card-actions .fbc-call{flex:1;justify-content:center;padding:13px;font-size:14px;border-radius:11px}
.fbc .fbc-card-actions .fbc-live{flex:1}
.fbc .fbc-card .fbc-live-actions button{flex:1;padding:12px 8px;font-size:12px}
.fbc .fbc-card .fbc-trash{font-size:17px;padding:10px}

/* ----- Call Mode ----- */
.fbc .fbc-mode{max-width:520px;margin:0 auto}
.fbc .fbc-mode-bar{display:flex;align-items:center;justify-content:space-between;gap:12px}
.fbc .fbc-mode-back{border:1px solid #dde7e0;background:#fff;border-radius:10px;padding:9px 14px;font:inherit;font-size:12px;font-weight:750;color:#33493b;cursor:pointer}
.fbc .fbc-mode-count{font-size:12px;font-weight:800;color:#87938a;font-variant-numeric:tabular-nums}
.fbc .fbc-mode-progress{height:5px;border-radius:10px;background:#e8efe9;overflow:hidden;margin-top:12px}
.fbc .fbc-mode-progress span{display:block;height:100%;background:linear-gradient(90deg,#0b8755,#42b883);transition:width .3s}
.fbc .fbc-mode-card{margin-top:22px;padding:26px 22px 22px;background:#fff;border:1px solid #e5ebe6;border-radius:18px;text-align:center;box-shadow:0 8px 28px rgba(20,50,30,.05)}
.fbc .fbc-mode-name{font-size:25px;font-weight:850;color:#17301f;line-height:1.2;overflow-wrap:anywhere}
.fbc .fbc-mode-sub{font-size:13px;color:#78867d;margin-top:7px}
.fbc .fbc-mode-number{display:inline-block;margin-top:16px;font-size:21px;font-weight:800;color:#0b7650;letter-spacing:.5px;text-decoration:none;font-variant-numeric:tabular-nums}
.fbc .fbc-mode-note{margin-top:14px;padding:11px 13px;border-radius:10px;background:#f7faf8;color:#5e6f64;font-size:12px;line-height:1.6;text-align:left}
.fbc .fbc-mode-tries{margin-top:12px;font-size:11px;color:#9aa59d}
.fbc .fbc-mode-call{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;margin-top:22px;padding:20px;border:0;border-radius:15px;background:linear-gradient(135deg,#0b7650,#17a06b);color:#fff;font:inherit;font-size:19px;font-weight:850;text-decoration:none;cursor:pointer;box-shadow:0 10px 26px rgba(11,118,80,.26)}
.fbc .fbc-mode-call:active{transform:translateY(1px)}
.fbc .fbc-mode-skip{display:flex;gap:10px;margin-top:14px}
.fbc .fbc-mode-skip button{flex:1;border:1px solid #e2eae4;background:#fff;border-radius:11px;padding:12px;font:inherit;font-size:12.5px;font-weight:750;color:#5e6f64;cursor:pointer}
.fbc .fbc-mode-skip button:disabled{opacity:.45;cursor:default}
.fbc .fbc-live-big{align-items:stretch;margin-top:20px;gap:12px}
.fbc .fbc-live-big .fbc-live-time{justify-content:center;font-size:16px}
.fbc .fbc-live-big .fbc-live-actions{gap:10px}
.fbc .fbc-live-big .fbc-live-actions button{flex:1;padding:18px 10px;font-size:15px;border-radius:13px}
.fbc .fbc-live-big .fbc-drop{flex:0 0 54px!important}
.fbc .fbc-live-big .fbc-auto{max-width:none;text-align:center;font-size:11px}
.fbc .fbc-mode-done{margin-top:40px;text-align:center}
.fbc .fbc-mode-tick{width:62px;height:62px;margin:0 auto;display:grid;place-items:center;border-radius:50%;background:#e6f6ec;color:#18703f;font-size:30px}
.fbc .fbc-mode-done h3{font-size:19px;margin:16px 0 8px;color:#17301f}
.fbc .fbc-mode-done p{font-size:12px;color:#78867d;line-height:1.7;max-width:330px;margin:0 auto 20px}

@media(max-width:760px){
  .fbc .fbc-bar>*{flex:1 1 auto}
  .fbc .fbc-detail-grid{grid-template-columns:1fr;gap:14px}
  .fbc .fbc-stats{grid-template-columns:1fr 1fr;gap:9px}
  .fbc .fbc-stat{padding:11px 13px}
  .fbc .fbc-stat b{font-size:19px}
}
`;
