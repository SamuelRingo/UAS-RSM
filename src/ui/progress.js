/**
 * AEGIS-AR best-run record (Blueprint v2.2 §8 optional: "best-run record in
 * localStorage with try/catch.")
 *
 * Records, per level id, the best (hearts, time) pair seen on a VICTORY.
 * "Best" = most hearts first, then fastest time as the tiebreak — matches
 * how a player would naturally compare two runs.
 */

const STORAGE_KEY = 'aegis-ar:best-runs'; // { [levelId]: { hearts, timeSec } }

function readAll() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {}; // storage unavailable/corrupt — treat as "no records yet", never throw
  }
}

function writeAll(data) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* best-effort only */ }
}

function isBetter(candidate, incumbent) {
  if (!incumbent) return true;
  if (candidate.hearts !== incumbent.hearts) return candidate.hearts > incumbent.hearts;
  return candidate.timeSec < incumbent.timeSec;
}

/** Call on a VICTORY event. Returns the stored best for this level (possibly just-updated). */
export function recordVictory(levelId, hearts, timeSec) {
  const all = readAll();
  const candidate = { hearts, timeSec };
  if (isBetter(candidate, all[levelId])) {
    all[levelId] = candidate;
    writeAll(all);
  }
  return all[levelId];
}

export function getBest(levelId) {
  return readAll()[levelId] || null;
}
