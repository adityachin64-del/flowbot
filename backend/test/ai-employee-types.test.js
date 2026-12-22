"use strict";
const test=require("node:test");const assert=require("node:assert/strict");
const T=require("../ai-employee-types");

test("every employee block counts as an AI Employee",()=>{
  for(const type of ["ai_employee","ai_employee_sarvam","ai_employee_pro","ai_sales_employee","ai_employee_scheduler"]) assert.ok(T.isAiEmployee(type),type);
  for(const type of ["ai_reply","ai_takeover","welcome","",null]) assert.equal(T.isAiEmployee(type),false,String(type));
});

test("only the Pro block opts into the owner loop",()=>{
  assert.ok(T.isProEmployee("ai_employee_pro"));
  assert.equal(T.isProEmployee("ai_employee"),false);
  assert.equal(T.isProEmployee("ai_employee_sarvam"),false);
  assert.equal(T.isProEmployee(undefined),false);
});

test("proEmployeeNodes picks the Pro blocks out of a mixed flow",()=>{
  const flow={nodes:[{id:"a",type:"ai_employee"},{id:"b",type:"ai_employee_pro"},{id:"c",type:"welcome"},{id:"d",type:"ai_employee_pro"}]};
  assert.deepEqual(T.proEmployeeNodes(flow).map(n=>n.id),["b","d"]);
  assert.deepEqual(T.proEmployeeNodes({}),[]);
  assert.deepEqual(T.proEmployeeNodes(null),[]);
});

test("the scheduler belongs to the scheduling employee and to nothing else",()=>{
  // The diary used to be a checkbox on all four employees. A flag set on any other
  // block is now dead config, not a calendar.
  assert.ok(T.schedulerAllowed({type:"ai_employee_scheduler",config:{schedulerEnabled:true}}));
  for(const type of ["ai_employee","ai_employee_sarvam","ai_employee_pro","ai_sales_employee"]){
    assert.equal(T.schedulerAllowed({type,config:{schedulerEnabled:true}}),false,type);
  }
  assert.equal(T.schedulerAllowed({type:"welcome",config:{schedulerEnabled:true}}),false);
  assert.equal(T.schedulerAllowed(null),false);
});

test("the scheduling employee has its diary without being configured, and can park it",()=>{
  assert.ok(T.schedulerAllowed({type:"ai_employee_scheduler"}),"a block nobody configured still books");
  assert.ok(T.schedulerAllowed({type:"ai_employee_scheduler",config:{}}));
  assert.equal(T.schedulerAllowed({type:"ai_employee_scheduler",config:{schedulerEnabled:false}}),false,"off is off");
});

test("the scheduling employee runs the owner loop, like Pro and Sales",()=>{
  assert.ok(T.isProEmployee("ai_employee_scheduler"));
  assert.ok(T.isSchedulerEmployee("ai_employee_scheduler"));
  assert.equal(T.isSchedulerEmployee("ai_employee_pro"),false);
});

test("nothing that acts on a diary is reachable from a block without one",()=>{
  // Three gates decide whether a block behaves like a scheduler: the planner's
  // prompt, the owner's booking API, and the reminder sweep. Each one used to
  // carry its own copy of the employee list, and each copy was a place for the
  // scheduler to survive its own removal.
  const fs=require("node:fs");
  const files=["engine.js","server.js","booking-api.js","plugins/mcp/mcp.js"];
  const stale=/\["ai_employee",\s*"ai_employee_sarvam",\s*"ai_employee_pro",\s*"ai_sales_employee"\]/;
  for(const file of files){
    const source=fs.readFileSync(require("node:path").join(__dirname,"..",file),"utf8");
    assert.equal(stale.test(source),false,file+" still hardcodes the old employee list");
  }
});

test("an untouched capture box means the basics, never nothing",()=>{
  // Empty used to mean "capture nothing": the planner was told the feature was off and
  // the save hook refused every record, so Data taken by AI stayed blank forever and the
  // builder never said why. Turning it off is captureEnabled:false, not an empty box.
  assert.equal(T.captureInstructionsOrDefault("Save the name only."),"Save the name only.");
  assert.equal(T.captureInstructionsOrDefault("","Save the name only."),"Save the name only.");
  assert.equal(T.captureInstructionsOrDefault(undefined,null),T.DEFAULT_CAPTURE_INSTRUCTIONS);
  assert.equal(T.captureInstructionsOrDefault("   "),T.DEFAULT_CAPTURE_INSTRUCTIONS);
  assert.ok(T.DEFAULT_CAPTURE_INSTRUCTIONS.trim().length>0);
});

test("every employee block ships a capture filter it can actually run on",()=>{
  // Three of the five shipped with captureInstructions:"" while Sales and Scheduler
  // shipped with real text, which is why Data taken by AI worked for exactly one block
  // type and looked broken on the rest.
  const fs=require("node:fs"),path=require("node:path");
  const source=fs.readFileSync(path.join(__dirname,"..","..","frontend","src","app","config.jsx"),"utf8");
  for(const type of T.AI_EMPLOYEE_TYPES){
    const block=source.slice(source.indexOf("\n  "+type+": {"));
    const defaults=block.slice(0,block.indexOf("\n  },"));
    const match=/captureInstructions:\s*"([^"]*)"/.exec(defaults);
    assert.ok(match,type+" has no captureInstructions default");
    assert.ok(match[1].trim().length>0,type+" ships an empty capture filter, which disables Data taken by AI");
  }
});
