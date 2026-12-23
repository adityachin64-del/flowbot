"use strict";
const test=require("node:test");const assert=require("node:assert/strict");
const{normalizeMemoryDelta,formatMemoryContext}=require("../ai-employee-memory");
test("normalizes bounded events and rejects sensitive keys",()=>{const r=normalizeMemoryDelta([{key:"Selected Treatment",value:"Laser",status:"selected"},{key:"Selected Treatment",value:"duplicate"},{key:"Appointment Date",value:"Tomorrow",status:"requested"},{key:"",value:"x"},{key:"Payment Secret",value:"secret"}]);assert.deepEqual(r,[{key:"selected_treatment",value:"Laser",status:"selected",kind:"fact"},{key:"appointment_date",value:"Tomorrow",status:"requested",kind:"fact"}]);assert.ok(r.every(x=>x.value.length<=240));});
test("renders status-aware current state and recent events",()=>{const s=formatMemoryContext({current:[{event_key:"treatment",value:"Laser",status:"selected"}],recent:[{event_key:"appointment_date",value:"Saturday",status:"requested"}]});assert.match(s,/treatment: Laser \[selected\]/);assert.match(s,/appointment date → Saturday \[requested\]/);});
test("empty memory adds no prompt context",()=>assert.equal(formatMemoryContext({current:[],recent:[]}),""));

test("a slot the diary refused is remembered as requested, not confirmed",()=>{
  const { downgradeUnbookedConfirmations } = require("../ai-employee-memory");
  const delta = [
    { key: "appointment", value: "Monday 28 December 15:00", status: "confirmed", kind: "booking" },
    { key: "requested_slot", value: "15:00", status: "confirmed", kind: "fact" },
    { key: "name", value: "Rohan Mehta", status: "confirmed", kind: "fact" },
    { key: "treatment", value: "Scaling", status: "selected", kind: "fact" },
  ];
  const out = downgradeUnbookedConfirmations(delta);
  // The two booking-shaped claims lose "confirmed"; they were never confirmed.
  assert.equal(out[0].status, "requested");
  assert.equal(out[1].status, "requested");
  // Who the customer is did not depend on the diary, so it is left alone.
  assert.equal(out[2].status, "confirmed");
  assert.equal(out[3].status, "selected");
  // The events themselves survive — the customer did ask.
  assert.equal(out.length, 4);
  assert.equal(out[0].value, "Monday 28 December 15:00");
});

test("the guard leaves a non-array and non-objects untouched",()=>{
  const { downgradeUnbookedConfirmations } = require("../ai-employee-memory");
  assert.equal(downgradeUnbookedConfirmations(null), null);
  assert.deepEqual(downgradeUnbookedConfirmations([null, "x"]), [null, "x"]);
});
