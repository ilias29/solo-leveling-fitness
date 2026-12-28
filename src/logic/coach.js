import { dayNumber, isDayKey, weekNumber } from "./dates.js";
import * as S from "../state/state.js";

export const COACH_MODES = ["kb", "arnold", "arnoldOneBell", "wall", "stretch"];
export const MODE_NAMES = { kb: "Full Body", arnold: "Arnold Basic 5", arnoldOneBell: "Arnold One-Bell", wall: "Wall", stretch: "Stretching" };
const STRENGTH = new Set(["kb", "arnold", "arnoldOneBell"]);
const READINESS = ["unknown", "ready", "tired", "pain"];
const EQUIPMENT = ["both", "bell", "dumbbell", "none"];
const MINUTES = [10, 20, 30, 40, 60];
export const RATINGS = { easy: "Άνετα, με καλή τεχνική", good: "Σωστή δυσκολία", hard: "Πολύ δύσκολα", pain: "Ενόχληση ή πόνος" };
const isObj = x => x && typeof x === "object" && !Array.isArray(x);

export function normalizeCoach(state) {
  if (!isObj(state.coach)) state.coach = {};
  const c = state.coach;
  if (!isObj(c.checkIn)) c.checkIn = {};
  if (!isObj(c.feedback)) c.feedback = {};
  if (!isObj(c.applied)) c.applied = {};
  return c;
}

export function checkInFor(state, day) {
  const c = state.coach?.checkIn ?? {};
  return {
    day,
    minutes: MINUTES.includes(c.minutes) ? c.minutes : 20,
    equipment: EQUIPMENT.includes(c.equipment) ? c.equipment : "both",
    readiness: c.day === day && READINESS.includes(c.readiness) ? c.readiness : "unknown"
  };
}
export function updateCheckIn(state, today, patch) {
  const next = { ...checkInFor(state, today), ...patch, day: today };
  if (!MINUTES.includes(next.minutes) || !EQUIPMENT.includes(next.equipment) || !READINESS.includes(next.readiness)) return false;
  normalizeCoach(state).checkIn = next;
  return true;
}

const entries = state => (Array.isArray(state.workoutHistory) ? state.workoutHistory : [])
  .filter(e => isDayKey(e?.day) && COACH_MODES.includes(e.mode) && Array.isArray(e.sets));
const completed = (state, today) => entries(state).filter(e => e.completedAt && e.day <= today)
  .sort((a,b) => b.day.localeCompare(a.day) || String(b.completedAt).localeCompare(String(a.completedAt)));
export function latestCompleted(state, today) { return completed(state, today)[0] ?? null; }
export function rateWorkout(state, id, rating) {
  if (!Object.hasOwn(RATINGS, rating) || typeof id !== "string" ||
      !entries(state).some(e => e.id === id && e.completedAt)) return false;
  normalizeCoach(state).feedback[id] = rating;
  return true;
}
function hasEquipment(mode, equipment) {
  if (!STRENGTH.has(mode)) return true;
  return equipment === "both" || (equipment === "bell" && mode === "arnoldOneBell");
}
function remainingSets(s, e, i) {
  if (S.usesSides(e)) return S.SIDES.reduce((sum, side) => sum + Math.max(0, S.setCount(s,e,i) - S.sideCount(s,i,side)), 0);
  return Math.max(0, S.setCount(s,e,i) - S.setProgress(s,e,i));
}
// Estimates, not deadlines: keep normal rest and never rush to finish.
export function estimatedMinutes(state, workouts, mode, remaining = false) {
  const s = state.sessions[mode], items = workouts[mode].items;
  const seconds = items.reduce((sum,e,i) => {
    const n = remaining ? remainingSets(s,e,i) : S.setCount(s,e,i) * (S.usesSides(e) ? 2 : 1);
    const v = S.value(s,e,i);
    const active = e.control === "ΧΡΟΝΟΣ" ? v : e.control === "ΜΕΤΡΑ" ? Math.max(30,v*2) : Math.max(20,v*3);
    return sum + n * (active + (mode === "stretch" ? 15 : state.restSeconds)) + (n ? 15 : 0);
  }, 0);
  return Math.ceil((seconds + (seconds ? 120 : 0)) / 60);
}
export function nextStep(state, workouts, mode) {
  const session = state.sessions[mode];
  const index = workouts[mode].items.findIndex((e,i) => remainingSets(session,e,i) > 0);
  if (index < 0) return { complete: true };
  const e = workouts[mode].items[index], target = S.setCount(session,e,index);
  return {
    index, name: e.name, cue: e.cue, amount: S.value(session,e,index), suffix: e.suffix,
    control: e.control, kg: S.usesWeight(e) ? S.weight(session,index) : null,
    sides: S.usesSides(e) ? S.SIDES.map(side => ({ side, done:S.sideCount(session,index,side), target })) : null,
    done: S.setProgress(session,e,index), target
  };
}
export function weeklyReview(state,today) {
  const wk = weekNumber(today), all = entries(state).filter(e => e.day <= today);
  const current = all.filter(e => weekNumber(e.day) === wk);
  const prev = all.filter(e => weekNumber(e.day) === wk-1);
  const count = (rows, fn) => new Set(rows.filter(fn).map(e => e.day)).size;
  return {
    days: count(current,e=>e.sets.length || e.completedAt),
    lastWeekDays: count(prev,e=>e.sets.length || e.completedAt),
    strengthDays: count(current,e=>STRENGTH.has(e.mode) && (e.completedAt || e.sets.length)),
    completed: current.filter(e=>e.completedAt).length,
    sets: current.reduce((sum,e)=>sum+e.sets.length,0),
    modes: COACH_MODES.map(mode=>({ mode,count:current.filter(e=>e.mode===mode && e.completedAt).length })),
    legacyDays: new Set((state.questDays ?? []).filter(d=>isDayKey(d) && d <= today && weekNumber(d)===wk && !current.some(e=>e.day===d))).size
  };
}
export function recommend(state, workouts, today) {
  const c = checkInFor(state,today), recent = entries(state).filter(e => e.day <= today && (e.sets.length || e.completedAt));
  const strength = recent.filter(e=>STRENGTH.has(e.mode));
  const hasCompletedToday = strength.some(e=>e.day===today && e.completedAt);
  const recentPrior = strength.some(e=>dayNumber(today)-dayNumber(e.day)===1);
  const weekday = ((dayNumber(today)+4)%7+7)%7; // Sunday=0
  const strengthDay = weekday===1 || weekday===5;
  const review = weeklyReview(state,today);
  const options = COACH_MODES.map(mode => {
    const session=state.sessions[mode], started = state.sessionDate===today && workouts[mode].items.some((e,i)=>S.setProgress(session,e,i)>0 || (S.usesSides(e) && S.SIDES.some(side=>S.sideCount(session,i,side)>0)));
    const minutes = estimatedMinutes(state,workouts,mode,started);
    let unavailable = "";
    if (!hasEquipment(mode,c.equipment)) unavailable = c.equipment==="dumbbell" ? "Δεν υπάρχει πλήρες πρόγραμμα μόνο με αλτήρα" : "Χρειάζεται άλλος εξοπλισμός";
    else if (c.readiness==="pain") unavailable = "Πρώτα ξεκούραση και επανεκτίμηση";
    else if (c.readiness==="unknown") unavailable = "Κάνε πρώτα το check-in";
    else if (STRENGTH.has(mode) && (c.readiness==="tired" || recentPrior || hasCompletedToday)) unavailable = "Σήμερα προτιμάμε αποκατάσταση";
    return {mode,minutes,started,unavailable};
  });
  const result = { checkIn:c, options, review, mode:null, reason:"", partial:false };
  if(c.readiness==="unknown") {result.reason="Δήλωσε πώς νιώθεις σήμερα για να προτείνω το κατάλληλο πρόγραμμα.";return result}
  if(c.readiness==="pain") {result.reason="Μην πιέσεις άσκηση που προκαλεί πόνο. Κάνε παύση και αν ο πόνος επιμένει ή χειροτερεύει, ζήτησε αξιολόγηση από επαγγελματία υγείας.";return result}
  const eligible = options.filter(o=>!o.unavailable);
  const canStrength = c.readiness==="ready" && strengthDay && !recentPrior && !hasCompletedToday && (review.strengthDays<2 || strength.some(e=>e.day===today && !e.completedAt));
  const pool = eligible.filter(o=>canStrength===STRENGTH.has(o.mode));
  const candidates = pool.length ? pool : eligible.filter(o=>!STRENGTH.has(o.mode));
  const counts = mode => recent.filter(e=>e.mode===mode && e.completedAt && dayNumber(today)-dayNumber(e.day)<28).length;
  const lastUse = mode => recent.filter(e=>e.mode===mode).map(e=>e.day).sort().at(-1) ?? "";
  const preference = o => o.mode==="arnold" ? 0 : o.mode==="kb" ? 1 : o.mode==="arnoldOneBell" ? 2 : o.mode==="wall" ? 0 : 1;
  let sorted = [...candidates].sort((a,b)=>
    Number(b.started)-Number(a.started) || Number(a.minutes>c.minutes)-Number(b.minutes>c.minutes) ||
    counts(a.mode)-counts(b.mode) || lastUse(a.mode).localeCompare(lastUse(b.mode)) || preference(a)-preference(b));
  if(c.readiness==="tired") sorted = sorted.sort((a,b)=>a.mode==="stretch" ? -1 : b.mode==="stretch" ? 1 : 0);
  const choice = sorted[0];
  if (!choice) {result.reason="Σήμερα δεν υπάρχει κατάλληλο πρόγραμμα με αυτές τις επιλογές. Ξεκουράσου ή έλεγξε τον εξοπλισμό σου.";return result}
  result.mode=choice.mode; result.partial=choice.minutes>c.minutes;
  if(choice.started) result.reason="Έχεις ήδη ξεκινήσει αυτό το πρόγραμμα. Συνέχισε από το σημείο που έμεινες, εφόσον αισθάνεσαι καλά.";
  else if(STRENGTH.has(choice.mode)) result.reason="Ημέρα ενδυνάμωσης. Επιλογή βάσει εξοπλισμού, χρόνου και πρόσφατης χρήσης των προγραμμάτων.";
  else if(c.readiness==="tired" || recentPrior || hasCompletedToday) result.reason="Προτεραιότητα η αποκατάσταση. Ήπια κίνηση μόνο αν αισθάνεσαι άνετα· η πλήρης ξεκούραση είναι αποδεκτή.";
  else if(!strengthDay || review.strengthDays>=2) result.reason="Σήμερα είναι ημέρα ελαφριάς κίνησης. Οι βασικές προπονήσεις είναι Δευτέρα και Παρασκευή.";
  else result.reason="Δεν υπάρχει πλήρες πρόγραμμα ενδυνάμωσης για τον διαθέσιμο εξοπλισμό. Διάλεξε ήπια κίνηση.";
  if(result.partial) result.reason+=" Ο πλήρης χρόνος είναι μεγαλύτερος από τον διαθέσιμο. Κάνε μόνο όσα προλαβαίνεις χωρίς βιασύνη· τα σετ αποθηκεύονται και χωρίς ολοκλήρωση quest.";
  return result;
}
function sameDose(entry,e,index,s) {
  const target=S.setCount(s,e,index), amount=S.value(s,e,index), kg=S.usesWeight(e)?S.weight(s,index):null;
  const all=entry.sets.filter(set=>set?.exercise===e.name);
  const sides=S.usesSides(e)?S.SIDES:[null];
  return all.length===target*sides.length &&
    sides.every(side=>all.filter(set=>(set.side??null)===side && set.amount===amount && (set.kg??null)===kg).length===target);
}
export function progression(state,workouts,mode,today) {
  const c=checkInFor(state,today), s=state.sessions[mode], w=workouts[mode];
  if (!w || !s || !STRENGTH.has(mode) || c.readiness!=="ready") return {message:"Κράτησε ελεγχόμενη τεχνική. Δεν χρειάζεται αύξηση σήμερα."};
  if (state.coach?.applied?.[mode]===today) return {message:"Έγινε ήδη μία προσαρμογή στο πρόγραμμα σήμερα. Μην αυξάνεις άλλη μεταβλητή."};
  if (w.items.some((e,i)=>remainingSets(s,e,i)<S.setCount(s,e,i)*(S.usesSides(e)?2:1))) return {message:"Προπόνηση σε εξέλιξη. Μην αλλάζεις τη δυσκολία στη μέση."};
  const previous = completed(state,today).filter(e=>e.mode===mode && e.day<today);
  const two = previous.filter((e,i)=>i===0 || e.day!==previous[i-1].day).slice(0,2);
  if (two.length<2) return {message:"Πρώτα δύο ολοκληρωμένες προπονήσεις αυτού του προγράμματος σε διαφορετικές ημέρες."};
  const ratings=two.map(e=>state.coach?.feedback?.[e.id]);
  if(ratings.some(r=>r==="pain"||r==="hard")) return {message:"Η προηγούμενη δυσκολία ή ενόχληση δεν δικαιολογεί αύξηση. Κράτησε ή μείωσε την επιβάρυνση και σταμάτα αν πονάς."};
  if(!ratings.every(r=>r==="easy")) return {message:"Αύξηση μόνο μετά από δύο άνετες, συγκρίσιμες προπονήσεις με καλή τεχνική. Κατέγραψε τη δυσκολία στο τέλος."};
  const candidates=w.items.map((e,i)=>({e,i})).filter(({e,i})=>e.control==="ΕΠΑΝΑΛΗΨΕΙΣ" && two.every(entry=>sameDose(entry,e,i,s)));
  for(const {e,i} of candidates) {
    const value=S.value(s,e,i);
    if(value<Math.min(S.maxValue(e),e.value+2,15)) return {index:i,kind:"reps",value:value+1,message:"Πρόταση: "+e.name+" · "+value+" → "+(value+1)+" επαναλήψεις, ίδια κιλά και σετ. Εφάρμοσε μόνο αν παραμένει άνετη η τεχνική."};
    if(S.setCount(s,e,i)===1) return {index:i,kind:"sets",value:2,message:"Πρόταση: "+e.name+" · 1 → 2 σετ, ίδιες επαναλήψεις και κιλά. Μόνο αν διαθέτεις χρόνο και αναρρώνεις καλά."};
  }
  return {message:candidates.length ? "Ίδια επιβάρυνση ή το μικρότερο διαθέσιμο βήμα βάρους σε μία άσκηση, μόνον όταν ελέγχεις την τεχνική. Όχι άλμα από 8 σε 16 kg. Τα κιλά δεν αλλάζουν αυτόματα." : "Τα τελευταία δύο σετ/βάρη δεν είναι συγκρίσιμα με τους σημερινούς στόχους. Κράτησε τη δυσκολία σταθερή."};
}
export function applyProgression(state,workouts,mode,today) {
  const p=progression(state,workouts,mode,today);
  if(!p.kind || !hasEquipment(mode,checkInFor(state,today).equipment) || recommend(state,workouts,today).options.find(o=>o.mode===mode)?.unavailable) return false;
  const s=state.sessions[mode],e=workouts[mode].items[p.index];
  if(p.kind==="reps") S.changeValue(s,e,p.index,p.value);
  else S.changeSetCount(s,e,p.index,p.value);
  normalizeCoach(state).applied[mode]=today;
  return true;
}
