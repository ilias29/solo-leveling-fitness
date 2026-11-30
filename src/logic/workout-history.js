import { todayKey, isDayKey } from "./dates.js";

function activeEntry(state, session, date) {
  const day = todayKey(date);
  const existing = state.workoutHistory.find(entry =>
    entry?.id && entry.id === session.historyId && entry?.mode === state.activeMode &&
    entry.day === day && Array.isArray(entry.sets) && !entry.completedAt);
  if (existing) return existing;
  const entry = { id: crypto.randomUUID(), mode: state.activeMode, day, sets: [] };
  session.historyId = entry.id;
  state.workoutHistory.push(entry);
  return entry;
}

export function recordSets(state, session, sets, date) {
  if (!sets.length) return;
  const timestamp = date.toISOString();
  const clock = [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map(value => String(value).padStart(2, "0")).join(":");
  activeEntry(state, session, date).sets.push(...sets.map(set => ({ ...set, timestamp, clock })));
}

export function finishWorkout(state, session, date) {
  activeEntry(state, session, date).completedAt = date.toISOString();
}

export function historyEntries(state) {
  const entries = state.workoutHistory.filter(entry =>
    isDayKey(entry?.day) && Array.isArray(entry.sets));
  const detailedDays = new Set(entries.filter(entry => entry.completedAt).map(entry => entry.day));
  const legacy = state.questDays.filter(day => !detailedDays.has(day)).map(day => ({ day }));
  return [...entries.reverse(), ...legacy].sort((a, b) => b.day.localeCompare(a.day));
}
