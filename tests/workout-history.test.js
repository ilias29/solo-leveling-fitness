import test from "node:test";
import assert from "node:assert/strict";
import { workouts } from "../src/data/workouts.js";
import { finishWorkout, historyEntries, recordSets } from "../src/logic/workout-history.js";
import { advanceSet, changeSetCount, prepareState, setProgress, sideCount } from "../src/state/state.js";
import { buildExport, parseImport } from "../src/backup/backup.js";
import { clone, v217Workout } from "./fixtures.js";

test("v2.1.7 combined progress becomes equal progress per side without invented set dates", () => {
  const state = prepareState(clone(v217Workout), workouts, "2026-10-17");
  const session = state.sessions.arnoldOneBell;
  const exercise = workouts.arnoldOneBell.items[2];
  assert.deepEqual(session.sideProgress[2], { left: 1, right: 1 });
  assert.equal(session.weights[2], 12.5);
  assert.equal(session.values[2], 9);
  assert.deepEqual(historyEntries(state), [{ day: "2026-10-16" }]);

  assert.deepEqual(advanceSet(session, exercise, 2, "left"), ["left"]);
  assert.deepEqual(advanceSet(session, exercise, 2, "left"), ["left"]);
  assert.deepEqual(advanceSet(session, exercise, 2, "left"), []);
  assert.equal(setProgress(session, exercise, 2), 1);
  assert.deepEqual(advanceSet(session, exercise, 2), ["right"]);
  assert.equal(setProgress(session, exercise, 2), 2);
  changeSetCount(session, exercise, 2, 2);
  assert.equal(sideCount(session, 2, "left"), 2);
  assert.equal(sideCount(session, 2, "right"), 2);
  assert.ok(session.done.includes(2));
});

test("recorded sets survive backup, day rollover and changes to exercise settings", () => {
  const date = new Date(2026, 9, 17, 18, 19, 20);
  const state = prepareState(clone(v217Workout), workouts, "2026-10-17");
  const session = state.sessions.arnoldOneBell;
  const set = { exercise: "Overhead Press", side: "left", number: 2, amount: 9, unit: "επαν.", kg: 12.5 };
  recordSets(state, session, [set], date);
  session.weights[2] = 8;
  finishWorkout(state, session, new Date(date.getTime() + 3000));
  const parsed = parseImport(buildExport(state));
  assert.ok(parsed.ok);
  const restored = prepareState(parsed.state, workouts, "2026-10-18");
  assert.equal(restored.sessions.arnoldOneBell.historyId, undefined);
  const [entry, old] = historyEntries(restored);
  assert.equal(entry.day, "2026-10-17");
  assert.equal(entry.mode, "arnoldOneBell");
  assert.equal(entry.completedAt, new Date(date.getTime() + 3000).toISOString());
  assert.deepEqual(entry.sets, [{ ...set, timestamp: date.toISOString(), clock: "18:19:20" }]);
  assert.deepEqual(old, { day: "2026-10-16" });
});
