import { migrate } from "./migrations.js";
import { isDayKey } from "../logic/dates.js";

export const ALLOWED_WEIGHTS = [8, 16, 32];
export const ALLOWED_SETS = [1, 2, 3, 4];
export const SIDES = ["left", "right"];

const clampSets = v => Math.max(1, Math.min(4, parseInt(v) || 1));
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

export function maxValue(item) {
  return item.maxValue ?? (item.control === "ΧΡΟΝΟΣ" ? 180 : 50);
}

export function usesWeight(item) {
  return item.equipment === "kettlebell" || item.equipment === "dumbbell";
}

export function usesSides(item) {
  return /\/ (πλευρά|χέρι)$/.test(item.suffix);
}

export function restDuration(seconds) {
  return Math.max(5, Math.min(600, parseInt(seconds, 10) || 60));
}

function parseWeight(value) {
  if (typeof value === "string") {
    value = value.trim();
    if (!/^\d+(?:[.,]\d+)?$/.test(value)) return null;
    value = Number(value.replace(",", "."));
  }
  return Number.isFinite(value) && value >= 0 ? value : null;
}

// Fills per-exercise defaults and keeps done/setProgress consistent.
// Data is keyed by exercise index, exactly as stored by previous versions.
export function normalizeSessions(state, workouts) {
  if (!isObj(state.lastXpDate)) state.lastXpDate = {};
  if (!Array.isArray(state.workoutHistory)) state.workoutHistory = [];
  state.restSeconds = restDuration(state.restSeconds);
  for (const [mode, w] of Object.entries(workouts)) {
    if (!isObj(state.sessions[mode])) state.sessions[mode] = {};
    const s = state.sessions[mode];
    const n = w.items.length;
    s.done = Array.isArray(s.done) ? [...new Set(s.done.map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < n))] : [];
    for (const k of ["values", "weights", "sets", "alternatives", "setProgress", "sideProgress"]) if (!isObj(s[k])) s[k] = {};
    w.items.forEach((e, i) => {
      if (!Number.isFinite(+s.values[i])) s.values[i] = e.value;
      if (usesWeight(e)) s.weights[i] = parseWeight(s.weights[i]) ?? (parseFloat(e.load) || 8);
      if (!Number.isFinite(+s.sets[i])) s.sets[i] = clampSets(e.sets);
      const target = clampSets(parseInt(s.sets[i]) || parseInt(e.sets));
      if (!Number.isFinite(+s.setProgress[i])) s.setProgress[i] = s.done.includes(i) ? target : 0;
      s.setProgress[i] = Math.max(0, Math.min(target, parseInt(s.setProgress[i]) || 0));
      if (usesSides(e)) {
        const previous = s.sideProgress[i];
        s.sideProgress[i] = Object.fromEntries(SIDES.map(side => {
          const count = previous?.[side] ?? s.setProgress[i];
          return [side, Math.max(0, Math.min(target, parseInt(count, 10) || 0))];
        }));
        s.setProgress[i] = Math.min(...Object.values(s.sideProgress[i]));
      }
      updateDone(s, i, target);
    });
  }
  return state;
}

// On a new calendar day, clear set progress of every mode.
// Reps, weights, set counts, alternatives and workout history are kept.
export function resetDailyProgress(state, workouts, today) {
  if (state.sessionDate === today) return false;
  for (const mode of Object.keys(workouts)) clearProgress(state.sessions[mode]);
  state.sessionDate = isDayKey(today) ? today : state.sessionDate;
  return true;
}

export function prepareState(raw, workouts, today) {
  const state = normalizeSessions(migrate(raw, today), workouts);
  resetDailyProgress(state, workouts, today);
  return state;
}

export function clearProgress(s) {
  s.done = [];
  s.setProgress = {};
  s.sideProgress = {};
  delete s.historyId;
}

export function setCount(s, item, i) {
  return Math.max(1, Math.min(4, parseInt(s.sets[i]) || parseInt(item.sets) || 1));
}

export function setProgress(s, item, i) {
  const target = setCount(s, item, i);
  if (s.done.includes(i)) return target;
  return Math.max(0, Math.min(target, parseInt(s.setProgress[i]) || 0));
}

export function changeSetCount(s, item, i, v) {
  const oldProgress = setProgress(s, item, i), target = clampSets(v);
  s.sets[i] = target;
  s.setProgress[i] = Math.min(oldProgress, target);
  if (usesSides(item)) {
    const progress = s.sideProgress[i];
    s.sideProgress[i] = Object.fromEntries(SIDES.map(side => [side, Math.min(progress?.[side] ?? oldProgress, target)]));
  }
  updateDone(s, i, target);
}

function updateDone(s, i, target) {
  if (s.setProgress[i] >= target) {
    if (!s.done.includes(i)) s.done.push(i);
  } else s.done = s.done.filter(x => x !== i);
}

export function sideCount(s, i, side) {
  return s.sideProgress[i]?.[side] ?? s.setProgress[i] ?? 0;
}

// Whole-set completion advances only the sides that have not yet done this set.
export function advanceSet(s, item, i, side) {
  const target = setCount(s, item, i);
  const count = setProgress(s, item, i);
  if (count >= target) return [];
  let recorded = [null];
  if (usesSides(item)) {
    const progress = s.sideProgress[i] ??= { left: count, right: count };
    recorded = SIDES.filter(key => side ? key === side && progress[key] < target : progress[key] === count);
    for (const key of recorded) progress[key]++;
    s.setProgress[i] = Math.min(progress.left, progress.right);
  } else s.setProgress[i] = count + 1;
  updateDone(s, i, target);
  return recorded;
}

export function resetExercise(s, i) {
  s.done = s.done.filter(x => x !== i);
  s.setProgress[i] = 0;
  delete s.sideProgress[i];
}

export function value(s, item, i) {
  return Math.max(1, Math.min(maxValue(item), parseInt(s.values[i]) || item.value));
}

export function changeValue(s, item, i, v) {
  s.values[i] = Math.max(1, Math.min(maxValue(item), parseInt(v) || 1));
}

export function weight(s, i) {
  return parseWeight(s.weights[i]) ?? 8;
}

export function changeWeight(s, i, v) {
  const kg = parseWeight(v);
  if (kg === null) return false;
  s.weights[i] = kg;
  return true;
}
