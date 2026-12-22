"use strict";

// The AI Employee block types, and which of them is the upgraded one.
//
// ai_employee_pro inherits everything an AI Employee already does — same model, same
// PDF knowledge, same memory, same booking tool — and adds the owner-in-the-loop
// learning and scheduler follow-ups on top. Those additions are deliberately kept to
// this type alone: a flow already running on an AI Employee block keeps behaving
// exactly as it did, and nobody's customers start receiving new messages because the
// product gained a feature. Opting in means dropping the Pro block on the canvas.

const PRO_EMPLOYEE_TYPE = "ai_employee_pro";
const SALES_EMPLOYEE_TYPE = "ai_sales_employee";
// The calendar scheduler belongs to one block and no other.
//
// It used to be a toggle on all four employees, which made every one of them a
// possible booking system and none of them obviously the booking system: an owner
// reading the canvas could not tell which block held the diary, and the planner
// carried booking rules through conversations that never book anything. Scheduling
// is now what a block IS, not a checkbox on a block that does something else.
const SCHEDULER_EMPLOYEE_TYPE = "ai_employee_scheduler";
const AI_EMPLOYEE_TYPES = ["ai_employee", "ai_employee_sarvam", PRO_EMPLOYEE_TYPE, SALES_EMPLOYEE_TYPE, SCHEDULER_EMPLOYEE_TYPE];
// Blocks that opted into the owner loop, the reminders and the customer recall. Sales
// is Pro with a selling layer on top, so it carries the same machinery — and the same
// deliberate exclusion of the two original blocks. Scheduling is Pro with a diary.
const OWNER_LOOP_TYPES = [PRO_EMPLOYEE_TYPE, SALES_EMPLOYEE_TYPE, SCHEDULER_EMPLOYEE_TYPE];

// What "Data taken by AI" captures when the owner has not written their own filter.
//
// An empty filter used to mean "capture nothing": the planner was told the feature was
// disabled and the save hook refused every record. Three of the five employee blocks
// shipped with it empty, so the Data taken by AI page was permanently blank for them and
// nothing in the builder said why. An owner who wants nothing captured turns the feature
// off (captureEnabled: false); leaving the box untouched now means the sensible basics.
const DEFAULT_CAPTURE_INSTRUCTIONS =
  "Save the customer's name, what they asked about, what they chose, any date or time " +
  "they asked for, and the status of their booking or order. Ignore greetings, small talk " +
  "and one-off general questions.";
const captureInstructionsOrDefault = (...values) => {
  for (const value of values) {
    const text = String(value || "").trim();
    if (text) return text;
  }
  return DEFAULT_CAPTURE_INSTRUCTIONS;
};

const isAiEmployee = (type) => AI_EMPLOYEE_TYPES.includes(String(type || ""));
const isProEmployee = (type) => OWNER_LOOP_TYPES.includes(String(type || ""));
const isSalesEmployee = (type) => String(type || "") === SALES_EMPLOYEE_TYPE;
const isSchedulerEmployee = (type) => String(type || "") === SCHEDULER_EMPLOYEE_TYPE;

/**
 * Whether a block may use the built-in calendar scheduler.
 *
 * The one gate every caller goes through, so the answer cannot drift between the
 * planner's prompt, the booking endpoint and the builder's UI. The block type
 * decides it; the owner's toggle can only switch off a diary it already has, and
 * a scheduling employee that was never configured still has one.
 */
const schedulerAllowed = (node) =>
  isSchedulerEmployee(node?.type) && node?.config?.schedulerEnabled !== false;

/** The nodes on a flow that run the owner loop and the reminders. */
const proEmployeeNodes = (flow) => (flow?.nodes || []).filter((node) => isProEmployee(node?.type));

module.exports = { AI_EMPLOYEE_TYPES, DEFAULT_CAPTURE_INSTRUCTIONS, captureInstructionsOrDefault, PRO_EMPLOYEE_TYPE, SALES_EMPLOYEE_TYPE, SCHEDULER_EMPLOYEE_TYPE, OWNER_LOOP_TYPES, isAiEmployee, isProEmployee, isSalesEmployee, isSchedulerEmployee, schedulerAllowed, proEmployeeNodes };
