"use strict";
const STATUSES=new Set(["discussed","selected","requested","confirmed","completed","cancelled","rejected"]);
const SENSITIVE=/(password|passcode|secret|token|api.?key|card.?number|cvv|otp|bank.?account|medical.?record)/i;
function normalizeMemoryDelta(input){if(!Array.isArray(input))return[];const out=[],seen=new Set();for(const item of input.slice(0,12)){if(!item||typeof item!=="object"||Array.isArray(item))continue;const key=String(item.key||"").trim().toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"").slice(0,64);const value=item.value==null?"":(typeof item.value==="object"?JSON.stringify(item.value):String(item.value)).trim().slice(0,240);const status=STATUSES.has(String(item.status||"").toLowerCase())?String(item.status).toLowerCase():"discussed";if(!key||!value||SENSITIVE.test(key)||seen.has(key))continue;seen.add(key);out.push({key,value,status,kind:String(item.kind||"fact").slice(0,32)});}return out;}
function formatMemoryContext(memory){if(!memory||typeof memory!=="object")return"";const current=Array.isArray(memory.current)?memory.current.slice(0,8):[],recent=Array.isArray(memory.recent)?memory.recent.slice(0,3):[];if(!current.length&&!recent.length)return"";const lines=["CUSTOMER MEMORY (append-only events; latest explicit state wins; status is important):"];for(const item of current){if(!item||!item.event_key||!item.value)continue;const date=item.created_at?" as of "+new Date(item.created_at).toISOString().slice(0,10):"";lines.push("- "+String(item.event_key).replace(/_/g," ")+": "+String(item.value).slice(0,180)+" ["+String(item.status||"discussed")+"]"+date);}if(recent.length){lines.push("Recent changes (oldest to newest):");for(const item of recent)if(item&&item.event_key&&item.value)lines.push("- "+String(item.event_key).replace(/_/g," ")+" → "+String(item.value).slice(0,120)+" ["+String(item.status||"discussed")+"]");}return lines.join("\n").slice(0,900);}
/**
 * Strip "confirmed" from a booking the diary never accepted.
 *
 * The planner writes its memory in the same breath as it asks for the booking, so on a
 * turn where the slot was refused it still records "appointment = Monday 15:00
 * [confirmed]". Nothing re-reads the diary afterwards, so on the next message the
 * employee believes its own note and tells the customer they are booked. That is how a
 * refused slot turns into a promised one, and it survives every later correction.
 *
 * The customer did ask, so the event is kept -- it is downgraded to "requested", which
 * is what actually happened, and only for events that are about the appointment.
 */
const BOOKING_KEY = /(appointment|booking|slot|schedul|reserv|sitting|visit)/i;
function downgradeUnbookedConfirmations(input) {
  if (!Array.isArray(input)) return input;
  return input.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    if (String(item.status || "").toLowerCase() !== "confirmed") return item;
    const isBooking = String(item.kind || "").toLowerCase() === "booking"
      || BOOKING_KEY.test(String(item.key || ""));
    return isBooking ? { ...item, status: "requested" } : item;
  });
}

module.exports={normalizeMemoryDelta,formatMemoryContext,downgradeUnbookedConfirmations};
