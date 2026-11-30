import { historyEntries } from "../logic/workout-history.js";

export const SIDE_LABELS = { left: "Αριστερά", right: "Δεξιά" };

export function initHistory(panel, titles) {
  const list = panel.querySelector("#historyList");
  const more = panel.querySelector("#historyMore");
  let limit = 12;
  let state;
  function paint() {
    if (!state || !panel.open) return;
    const entries = historyEntries(state);
    const expanded = new Set([...list.querySelectorAll("details[open]")].map(node => node.dataset.entry));
    list.textContent = entries.length ? "" : "Τα σετ θα εμφανίζονται εδώ μόλις τα καταγράφεις.";
    for (const entry of entries.slice(0, limit)) {
      const day = entry.day.split("-").reverse().join("/");
      if (!entry.sets) {
        const node = document.createElement("p");
        node.textContent = day + " · Παλαιότερη ολοκληρωμένη προπόνηση";
        list.append(node);
        continue;
      }
      const node = document.createElement("details");
      node.dataset.entry = entry.id;
      node.open = expanded.has(node.dataset.entry);
      const summary = document.createElement("summary");
      const title = Object.hasOwn(titles, entry.mode) ? titles[entry.mode] : "Προπόνηση";
      const progress = entry.completedAt ? "Ολοκληρώθηκε" : "Καταγεγραμμένα σετ";
      summary.textContent = day + " · " + title + " · " + progress + " (" + entry.sets.length + ")";
      const sets = document.createElement("ul");
      for (const set of entry.sets) {
        if (typeof set?.exercise !== "string" || !Number.isFinite(set.amount)) continue;
        const row = document.createElement("li");
        const time = document.createElement("time");
        time.dateTime = typeof set.timestamp === "string" ? set.timestamp : "";
        time.textContent = typeof set.clock === "string" ? set.clock : "";
        const side = Object.hasOwn(SIDE_LABELS, set.side) ? " · " + SIDE_LABELS[set.side] : "";
        const weight = Number.isFinite(set.kg) ? " · " + set.kg.toLocaleString("el-GR") + " kg" : "";
        row.append(time, " · " + set.exercise + side + " · Σετ " + set.number + " · " + set.amount + " " + set.unit + weight);
        sets.append(row);
      }
      node.append(summary, sets);
      list.append(node);
    }
    more.hidden = limit >= entries.length;
  }
  more.onclick = () => { limit += 12; paint(); };
  panel.addEventListener("toggle", paint);
  return nextState => { state = nextState; paint(); };
}

export function initCountdown(panel) {
  const title = panel.querySelector("strong");
  const time = panel.querySelector("[role=timer]");
  const status = panel.querySelector("[role=status]");
  const pause = panel.querySelector("#pauseCountdown");
  let deadline = 0;
  let remaining = 0;
  let interval;

  function stopClock() {
    clearInterval(interval);
    deadline = 0;
  }

  function tick() {
    if (deadline) remaining = Math.max(0, deadline - Date.now());
    const seconds = Math.ceil(remaining / 1000);
    time.textContent = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    if (seconds === 0) {
      stopClock();
      pause.disabled = true;
      status.textContent = "Ο χρόνος τελείωσε.";
    }
  }

  function resume() {
    deadline = Date.now() + remaining;
    interval = setInterval(tick, 200);
    pause.textContent = "Παύση";
    tick();
  }

  pause.onclick = () => {
    if (!deadline) return resume();
    tick();
    stopClock();
    pause.textContent = "Συνέχεια";
  };
  panel.querySelector("#closeCountdown").onclick = () => {
    stopClock();
    panel.hidden = true;
  };
  document.addEventListener("visibilitychange", () => { if (deadline) tick(); });
  return (label, seconds) => {
    stopClock();
    title.textContent = label;
    status.textContent = "";
    pause.disabled = false;
    remaining = seconds * 1000;
    panel.hidden = false;
    resume();
  };
}
