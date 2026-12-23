"use strict";
const test=require("node:test");const assert=require("node:assert/strict");
const L=require("../ai-employee-learning");

test("owner numbers drop separators, duplicates and unreachable fragments",()=>{
  assert.deepEqual(L.ownerNumbers({learningOwnerNumbers:"+91 73850 41646, 919849269933\n+91-7385041646; 123"}),
    ["917385041646","919849269933"]);
  assert.deepEqual(L.ownerNumbers({learningOwnerNumbers:["+1 (555) 329-9193"]}),["15553299193"]);
  assert.deepEqual(L.ownerNumbers({}),[]);
});

test("owner match tolerates a missing country code on either side",()=>{
  const s={learningOwnerNumbers:"+91 7385041646"};
  assert.ok(L.isOwnerNumber(s,"917385041646"));
  assert.ok(L.isOwnerNumber(s,"7385041646"));
  assert.ok(!L.isOwnerNumber(s,"919849269933"));
  assert.ok(!L.isOwnerNumber(s,"1646")); // too short to identify anyone
});

test("alerts stay off until a number is configured",()=>{
  assert.equal(L.alertsEnabled({}),false);
  assert.equal(L.alertsEnabled({learningOwnerNumbers:"917385041646"}),true);
  assert.equal(L.alertsEnabled({learningOwnerNumbers:"917385041646",learningOwnerAlerts:false}),false);
});

test("answer command carries the id and the whole answer",()=>{
  assert.deepEqual(L.parseOwnerCommand("#a12 We open at 9am on Sundays."),
    {kind:"answer",questionId:"12",answer:"We open at 9am on Sundays."});
  assert.deepEqual(L.parseOwnerCommand("#A 12\nTwo lines\nof answer"),
    {kind:"answer",questionId:"12",answer:"Two lines\nof answer"});
  assert.equal(L.parseOwnerCommand("#a12").kind,"answer_missing_text");
});

test("learn command splits on the first pipe only",()=>{
  assert.deepEqual(L.parseOwnerCommand("#learn Do you deliver? | Yes, 10 km | ₹300 extra"),
    {kind:"learn",question:"Do you deliver?",answer:"Yes, 10 km | ₹300 extra"});
  assert.equal(L.parseOwnerCommand("#learn no pipe here").kind,"learn_malformed");
});

test("ordinary customer text never parses as a command",()=>{
  assert.equal(L.parseOwnerCommand("what are your prices?"),null);
  assert.equal(L.parseOwnerCommand("#1 please"),null);      // handoff resolver's own command
  assert.equal(L.parseOwnerCommand("#awesome service"),null);
  assert.equal(L.parseOwnerCommand(""),null);
});

test("question list tells the owner exactly what to type back",()=>{
  const text=L.ownerQuestionList([{id:7,question:"Do you open on Sunday?",waiting:2}]);
  assert.match(text,/#a7/);
  assert.match(text,/2 waiting/);
  assert.equal(L.ownerQuestionList([]),"✅ No open questions. Your AI employee is answering everything it is asked.");
});

test("a timed-out escalation admits it instead of going quiet",()=>{
  const text=L.customerNoAnswerYet("Do you treat children under 5?");
  assert.match(text,/Do you treat children under 5\?/);
  assert.match(text,/still don't have a confirmed answer/);
  assert.doesNotMatch(text,/undefined|null/);
});

test("the second owner ping names the cost of the silence",()=>{
  const one=L.ownerStaleAlert("Do you deliver?",9,24,1);
  assert.match(one,/24 hours/);
  assert.match(one,/#a9/);
  assert.match(one,/1 customer was told/);
  const many=L.ownerStaleAlert("Do you deliver?",9,1,3);
  assert.match(many,/1 hour\b/);
  assert.match(many,/3 customers were told/);
});

test("reminder names the business timezone and skips a missing time",()=>{
  const withTime=L.bookingReminder({booking_date:"2026-12-20",booking_time:"15:30",timezone:"Asia/Kolkata",customer_name:"Asha"},"My Body Clinic");
  assert.match(withTime,/Hi Asha/);
  assert.match(withTime,/2026-12-20 at 15:30 \(Asia\/Kolkata\)/);
  assert.match(withTime,/My Body Clinic/);
  const dateOnly=L.bookingReminder({booking_date:"2026-12-20",timezone:"Asia/Kolkata"},"");
  assert.match(dateOnly,/2026-12-20 \(Asia\/Kolkata\)/);
  assert.doesNotMatch(dateOnly,/undefined/);
});

test("the queue asks whether an answer was found, not whether context was assembled",()=>{
  // Canvas JSON is appended to the employee's context on every single turn. While it
  // shared one array with the real knowledge, `combined` was never empty, so the guard
  // below it could never fire and no question reached the Learning Center for weeks.
  // The guard must read the answers, never the assembled context.
  const fs=require("node:fs"),path=require("node:path");
  const source=fs.readFileSync(path.join(__dirname,"..","server.js"),"utf8");
  assert.ok(/const answerItems = \[/.test(source),"server.js no longer separates answers from scaffolding");
  assert.ok(/if \(!answerItems\.length && businessSpecific\)/.test(source),
    "the Learning Center queue is not guarded on the answers it found");
  assert.equal(/if \(!combined\.length/.test(source),false,
    "a guard is keyed on the assembled context again, which is always non-empty");
  // Whatever is always present must not be counted as an answer.
  const answers=/const answerItems = \[(.*)\]\.filter\(Boolean\);/.exec(source);
  assert.ok(answers,"answerItems is no longer a single filtered list");
  assert.equal(/botStructureJson/.test(answers[1]),false,"canvas JSON counts as an answer again");
});

test("escalating a question does not excuse forgetting the customer",()=>{
  // The message that triggers an escalation normally carries durable facts as well --
  // the package they settled on, the branch they use. The escalation instruction used
  // to take the whole turn, so a Pro block recorded one memoryDelta event where Sales
  // recorded three, and the customer had to repeat themselves in the next conversation.
  const fs=require("node:fs"),path=require("node:path");
  const source=fs.readFileSync(path.join(__dirname,"..","server.js"),"utf8");
  const escalation=/NO VERIFIED ANSWER EXISTS[\s\S]{0,1400}?\n\s*\);/.exec(source);
  assert.ok(escalation,"the escalation instruction is no longer recognisable");
  assert.ok(/memoryDelta/.test(escalation[0]),
    "the escalation instruction no longer tells the planner to keep recording the customer");
  assert.ok(/dataAction/.test(escalation[0]),
    "the escalation instruction no longer tells the planner to keep capturing owner data");
});
