"use strict";

// Standing instructions: work the employee does when nobody has messaged it.
//
// The first version of this was a hardcoded sweep -- read this column, compare it
// to that many days, format the message this way. It worked, and it could only ever
// do the one thing it was written for. An owner who wanted low stock, or unpaid
// invoices, or today's bookings, needed another sweep written for each.
//
// So the owner writes what they want checked in their own words, and the employee
// does it with the tools it already has. The runner decides WHEN; the employee
// decides what to look at and what is worth saying.

const MIN_HOURS = 1;
const DEFAULT_HOURS = 24;
const MAX_HOURS = 24 * 14;
const NOTHING = "NOTHING TO REPORT";

/** The checks configured on a block, cleaned up and bounded. */
function checksOn(node) {
  const raw = node?.config?.scheduledChecks;
  const list = Array.isArray(raw) ? raw : [];
  return list.slice(0, 10).map((check, index) => {
    const instruction = String(check?.instruction || "").trim().slice(0, 2000);
    if (!instruction) return null;
    // A value that is not a positive number of hours falls back to daily, never to
    // the minimum: a typo should not quietly put the employee on an hourly timer
    // and bill the owner for it. Real values are clamped into range.
    const asked = Number(check?.everyHours);
    const hours = Number.isFinite(asked) && asked > 0
      ? Math.min(MAX_HOURS, Math.max(MIN_HOURS, Math.round(asked)))
      : DEFAULT_HOURS;
    return { id: String(check?.id || `check-${index + 1}`).slice(0, 60), instruction, everyHours: hours };
  }).filter(Boolean);
}

// Whether a check is due is decided by the claim in SQL, not here. Two cron hits
// can arrive at once, and only a conditional UPDATE settles which of them does the
// work -- a JavaScript answer to the same question would be a second opinion that
// bills the owner twice.

/**
 * The conversation a check runs in.
 *
 * Its own contact, so a check never lands in a customer's thread, and the same
 * contact every time, so the employee can see what it told the owner yesterday and
 * report what changed rather than repeating itself.
 */
const checkContact = (nodeId, checkId) => `check:${nodeId}:${checkId}`.slice(0, 120);

/**
 * What the employee is actually asked, each time.
 *
 * It is talking to its owner, not a customer, so the usual greeting-and-help-you
 * shape is wrong, and it has to be able to decline to say anything: a check that
 * reports "all good" every morning is a check the owner stops reading.
 */
function prompt(instruction) {
  return [
    "SCHEDULED CHECK. This is not a customer. You are reporting to the business owner, by yourself, on a timer.",
    "Do what the standing instruction says using your tools, reading the real data before you say anything about it.",
    `If there is nothing the owner needs to act on, reply with exactly ${NOTHING} and nothing else.`,
    "You have reported before in this conversation. Say what has changed since then; do not repeat a warning the owner has already had unless it has become more urgent.",
    "No greeting, no sign-off, no offer of further help. Write what the owner needs to read and stop.",
    "",
    `STANDING INSTRUCTION: ${instruction}`,
  ].join("\n");
}

/** What of the employee's reply is worth sending, if any. */
function reportable(replies) {
  const text = (Array.isArray(replies) ? replies : [replies])
    .map((reply) => String(reply ?? "").trim()).filter(Boolean).join("\n\n").trim();
  if (!text) return "";
  // An employee with nothing to say must be able to say so without the owner's
  // phone buzzing for it.
  const bare = text.replace(/[\s.!*_]/g, "").toUpperCase();
  if (bare === NOTHING.replace(/\s/g, "") || bare === "") return "";
  return text;
}

module.exports = { checksOn, checkContact, prompt, reportable, NOTHING, MIN_HOURS, MAX_HOURS, DEFAULT_HOURS };
