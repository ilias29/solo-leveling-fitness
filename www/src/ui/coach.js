import { todayKey } from "../logic/dates.js";
import { checkInFor, updateCheckIn, recommend, nextStep, latestCompleted, rateWorkout, RATINGS, MODE_NAMES, progression, applyProgression } from "../logic/coach.js";

export function initCoach({ getState, workouts, save, render, openMode }) {
  const $ = id => document.getElementById(id);
  const fields = { minutes: $("coachMinutes"), equipment: $("coachEquipment"), readiness: $("coachReadiness") };
  function scrollTo(target) {
    if (!target) return;
    target.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
    if (target.matches("button")) target.focus({preventScroll:true});
  }
  function goNext(mode = getState().activeMode) {
    const state=getState(), today=todayKey(), option=recommend(state,workouts,today).options.find(o=>o.mode===mode);
    if (!option || option.unavailable) { scrollTo($("systemCoach")); return; }
    if (state.activeMode!==mode) openMode(mode);
    const step=nextStep(getState(),workouts,mode);
    scrollTo(step.complete ? $("complete") : $("list").children[step.index]);
  }
  for(const [key,field] of Object.entries(fields)) field.onchange=()=>{
    if(updateCheckIn(getState(),todayKey(),{[key]:key==="minutes"?Number(field.value):field.value})){save();render()}
  };
  $("coachStart").onclick=()=>{
    const result=recommend(getState(),workouts,todayKey());
    if(result.mode) goNext(result.mode);
  };
  $("coachContinue").onclick=()=>goNext();
  $("coachRateLatest").onclick=()=>scrollTo($("coachFeedback"));
  $("coachApply").onclick=()=>{
    const state=getState(),mode=state.activeMode,today=todayKey();
    if(applyProgression(state,workouts,mode,today)){save();render()}
  };
  $("coachRating").onchange=()=>{
    const state=getState(), today=todayKey(), last=latestCompleted(state,today);
    const rating=$("coachRating").value;
    if(last && rateWorkout(state,last.id,rating)){
      if (rating==="pain" && last.day===today) updateCheckIn(state,today,{readiness:"pain"});
      save();render();
    }
  };
  function renderCoach() {
    const state=getState(), today=todayKey(), result=recommend(state,workouts,today);
    const c=checkInFor(state,today);
    for(const [key,field] of Object.entries(fields)) field.value=String(c[key]);
    $("coachName").textContent=result.mode?MODE_NAMES[result.mode]:c.readiness==="pain"?"Παύση για σήμερα":"Το σημερινό σου check-in";
    $("coachReason").textContent=result.reason;
    const choice=result.options.find(o=>o.mode===result.mode);
    $("coachTime").textContent=choice?choice.minutes+"′ εκτίμηση"+(result.partial?" · μερική συνεδρία":""):"";
    $("coachStart").hidden=!choice;
    $("coachStart").textContent=choice?.started?"Συνέχισε από το επόμενο σετ":"Άνοιξε προτεινόμενο πρόγραμμα";
    $("coachOptions").replaceChildren();
    for(const option of result.options) {
      const row=document.createElement("button");
      row.type="button";row.className="coach-option";row.dataset.coachMode=option.mode;
      row.disabled=!!option.unavailable;
      row.setAttribute("aria-label",MODE_NAMES[option.mode]);
      const name=document.createElement("strong"); name.textContent=MODE_NAMES[option.mode]+(result.mode===option.mode?" ✓":"");
      const desc=document.createElement("span"); desc.textContent=option.unavailable || (option.minutes+"′ εκτίμηση"+(option.started?" · σε εξέλιξη":"")+(option.minutes>c.minutes?" · μερική συνεδρία":""));
      row.append(name,desc);row.onclick=()=>goNext(option.mode); $("coachOptions").append(row);
    }
    const w=result.review;
    $("coachWeek").textContent=w.days+" ημέρες με αναλυτική καταγραφή · "+w.strengthDays+"/2 ημέρες ενδυνάμωσης · "+w.sets+" καταγραφές σετ"+(w.legacyDays?" · "+w.legacyDays+" παλαιότερες ημέρες χωρίς λεπτομέρειες":"");
    $("coachCompare").textContent="Προηγούμενη εβδομάδα: "+w.lastWeekDays+" ημέρες με αναλυτική καταγραφή. Η συνέπεια είναι στόχος, όχι αγώνας για XP.";
    $("coachModeStats").textContent=w.modes.map(m=>MODE_NAMES[m.mode]+": "+m.count).join(" · ");
    const last=latestCompleted(state,today);
    $("coachFeedback").hidden=!last;
    $("coachRateLatest").hidden=!last || last.day!==today;
    if(last){
      $("coachFeedbackTitle").textContent=MODE_NAMES[last.mode]+" · "+last.day+" — Πώς πήγε;";
      const rating=state.coach?.feedback?.[last.id];
      $("coachRating").value=Object.hasOwn(RATINGS,rating)?rating:"";
      $("coachRatingStatus").textContent=Object.hasOwn(RATINGS,rating)?"Αποθηκεύτηκε. Χρησιμοποιείται στην επόμενη πρόταση.":"Η απάντηση δεν επηρεάζει τα XP.";
    }
    const mode=state.activeMode, option=result.options.find(o=>o.mode===mode);
    const step=nextStep(state,workouts,mode);
    $("coachCurrent").textContent=MODE_NAMES[mode];
    const blocked=!!option?.unavailable;
    $("coachContinue").hidden=blocked;
    $("coachContinue").textContent=step.complete?"Πήγαινε στο Complete Quest":"Πήγαινε στην άσκηση";
    $("coachStepTitle").textContent=blocked?"Πριν συνεχίσεις":step.complete?"Όλα τα σετ ολοκληρώθηκαν":"Επόμενο: "+step.name;
    const units={"ΧΡΟΝΟΣ":"δλ.","ΜΕΤΡΑ":"μ.","ΒΗΜΑΤΑ":"βήματα","ΕΠΑΝΑΛΗΨΕΙΣ":"επαν."};
    const dose=step.complete?"":"Στόχος: "+step.amount+" "+(units[step.control]??"")+(step.kg===null?"":" · "+String(step.kg).replace(".",",")+" kg")+" · "+(step.sides?step.sides.map(s=>(s.side==="left"?"Αριστερά":"Δεξιά")+" "+s.done+"/"+s.target).join(", "):step.done+"/"+step.target+" σετ");
    $("coachDose").textContent=blocked?option.unavailable:dose;
    $("coachCue").textContent=blocked ? "Άλλαξε τις επιλογές στο check-in ή κάνε παύση. Τα δεδομένα σου παραμένουν." : step.complete?"Καταχώρισε το quest και έπειτα δήλωσε τη δυσκολία.":step.cue+" Κατέγραψε το σετ μόνο αφού το κάνεις. Χρησιμοποίησε το διάλειμμα πριν συνεχίσεις.";
    const p=blocked?{message:""}:progression(state,workouts,mode,today);
    $("coachProgression").textContent=p.message;
    $("coachApply").hidden=!p.kind || blocked;
  }
  return { render:renderCoach, goNext, feedback:()=>scrollTo($("coachFeedback")) };
}
