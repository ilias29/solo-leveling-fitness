import test from "node:test";
import assert from "node:assert/strict";
import { workouts } from "../src/data/workouts.js";
import * as S from "../src/state/state.js";
import * as C from "../src/logic/coach.js";
import { clone, v218WithHistory } from "./fixtures.js";
import { buildExport, parseImport } from "../src/backup/backup.js";
const today="2026-12-28"; // Monday
const fresh=(day=today)=>S.prepareState({},workouts,day);
const ready=(s,day=today,patch={})=>C.updateCheckIn(s,day,{readiness:"ready",minutes:40,...patch});
function record(s,day,mode,rating="easy",complete=true) {
  const x=s.sessions[mode],sets=workouts[mode].items.flatMap((e,i)=>
    (S.usesSides(e)?S.SIDES:[null]).flatMap(side=>Array.from({length:S.setCount(x,e,i)},(_,n)=>({exercise:e.name,side,number:n+1,amount:S.value(x,e,i),kg:S.usesWeight(e)?S.weight(x,i):null}))));
  const entry={id:day+mode,day,mode,sets, ...(complete?{completedAt:day+"T17:00:00.000Z"}:{})};
  s.workoutHistory.push(entry);
  if(complete && rating) C.rateWorkout(s,entry.id,rating);
  return entry;
}
test("v2.1.8 upgrades with XP, exact set history, partial progress and settings intact",()=>{
 const s=S.prepareState(clone(v218WithHistory),workouts,today);
 assert.equal(s.schemaVersion,4);assert.equal(s.xp,350);assert.equal(s.restSeconds,75);
 assert.equal(s.sessions.arnold.setProgress[0],1);assert.deepEqual(s.workoutHistory,v218WithHistory.workoutHistory);
 assert.equal(s.sessions.arnold.historyId,"unfinished");assert.deepEqual(s.questDays,v218WithHistory.questDays);
 assert.equal(C.checkInFor(s,today).readiness,"unknown");
});
test("daily check-in persists but readiness resets next day",()=>{
 const s=fresh();ready(s,today,{minutes:10,equipment:"bell"});
 assert.equal(C.checkInFor(s,today).readiness,"ready");
 assert.deepEqual(C.checkInFor(s,"2026-12-29"),{day:"2026-12-29",minutes:10,equipment:"bell",readiness:"unknown"});
 assert.equal(C.updateCheckIn(s,today,{minutes:-1}),false);
 assert.deepEqual(parseImport(buildExport(s)).state,s);
});
test("all five programs surfaced; no recommendation until readiness known",()=>{
 const s=fresh();const r=C.recommend(s,workouts,today);
 assert.equal(r.mode,null);assert.equal(r.options.length,5);assert.ok(r.options.every(o=>o.unavailable));
 ready(s);const rr=C.recommend(s,workouts,today);
 assert.equal(rr.mode,"arnold");assert.ok(rr.options.every(o=>!o.unavailable));
});
test("equipment narrows strength choice; short time is explicitly a partial session",()=>{
 const s=fresh();ready(s,today,{equipment:"bell",minutes:10});const r=C.recommend(s,workouts,today);
 assert.equal(r.mode,"arnoldOneBell");assert.equal(r.partial,true);
 assert.ok(r.options.find(o=>o.mode==="kb").unavailable);
 ready(s,today,{equipment:"none"});assert.ok(["wall","stretch"].includes(C.recommend(s,workouts,today).mode));
});
test("tiredness is recovery only and pain yields no coach workout",()=>{
 const s=fresh();ready(s,today,{readiness:"tired"});
 assert.equal(C.recommend(s,workouts,today).mode,"stretch");
 ready(s,today,{readiness:"pain"});const r=C.recommend(s,workouts,today);
 assert.equal(r.mode,null);assert.ok(r.options.every(o=>o.unavailable));
});
test("recent strength, rest days and today's completed strength prevent a hard recommendation",()=>{
 const s=fresh();ready(s);record(s,"2026-12-27","kb");
 assert.ok(["wall","stretch"].includes(C.recommend(s,workouts,today).mode));
 const t=fresh();ready(t);record(t,today,"arnold");
 assert.ok(["wall","stretch"].includes(C.recommend(t,workouts,today).mode));
 const q=fresh("2026-12-29");ready(q,"2026-12-29");
 assert.ok(["wall","stretch"].includes(C.recommend(q,workouts,"2026-12-29").mode));
});
test("coach rotates the least recently used suitable strength alternative",()=>{
 const s=fresh();ready(s,today,{minutes:60});record(s,"2026-12-25","arnold");record(s,"2026-12-21","kb");
 assert.equal(C.recommend(s,workouts,today).mode,"arnoldOneBell");
});
test("resume same-day partial program even on second strength day of week",()=>{
 const friday="2027-01-01",s=fresh(friday);ready(s,friday);
 record(s,today,"arnold");
 s.sessions.kb.setProgress[0]=1;record(s,friday,"kb",null,false);
 assert.equal(C.recommend(s,workouts,friday).mode,"kb");
});
test("next step uses actual set and each side; completion does not invent a set",()=>{
 const s=fresh(),session=s.sessions.kb;
 for(let i=0;i<2;i++) S.advanceSet(session,workouts.kb.items[0],0);
 S.advanceSet(session,workouts.kb.items[1],1,"left");
 const step=C.nextStep(s,workouts,"kb");
 assert.equal(step.index,1);assert.deepEqual(step.sides,[{side:"left",done:1,target:2},{side:"right",done:0,target:2}]);
});
test("progression requires two easy comparable days, is explicit and limited to one change",()=>{
 const s=fresh();ready(s);const a=record(s,"2026-12-21","arnold");
 const b=record(s,"2026-12-25","arnold",null);
 assert.ok(!C.progression(s,workouts,"arnold",today).kind);
 assert.ok(C.rateWorkout(s,b.id,"easy"));
 const p=C.progression(s,workouts,"arnold",today);
 assert.equal(p.kind,"reps");assert.equal(p.index,0);assert.equal(p.value,13);
 assert.equal(s.sessions.arnold.values[0],12);
 assert.ok(C.applyProgression(s,workouts,"arnold",today));
 assert.equal(s.sessions.arnold.values[0],13);assert.equal(s.sessions.arnold.weights[0],8);
 assert.equal(s.xp,0);assert.equal(C.applyProgression(s,workouts,"arnold",today),false);
 assert.ok(!C.rateWorkout(s,a.id,"invalid"));
});
test("pain, hard feedback, changed doses and unfinished current sets block progression",()=>{
 const s=fresh();ready(s);const a=record(s,"2026-12-21","arnold");const b=record(s,"2026-12-25","arnold","hard");
 assert.ok(!C.progression(s,workouts,"arnold",today).kind);
 C.rateWorkout(s,b.id,"easy");for(const e of a.sets) e.kg=200;
 assert.ok(!C.progression(s,workouts,"arnold",today).kind);
 s.sessions.arnold.setProgress[0]=1;assert.equal(C.applyProgression(s,workouts,"arnold",today),false);
});
test("weekly review separates real detailed days from old untyped XP dates",()=>{
 const s=fresh();ready(s);record(s,today,"kb");record(s,today,"wall");record(s,"2026-12-25","stretch");
 s.questDays.push(today,"2026-12-29","2026-12-25");
 const r=C.weeklyReview(s,today);assert.equal(r.days,1);assert.equal(r.lastWeekDays,1);assert.equal(r.strengthDays,1);
 assert.equal(r.completed,2);assert.equal(r.legacyDays,0);assert.ok(r.sets>0);
});
