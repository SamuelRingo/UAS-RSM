#!/usr/bin/env node
/**
 * AEGIS-AR headless balance harness (Blueprint v2.2 §9.1).
 *
 * node tools/balance.mjs
 *
 * For each level: enumerates all static loadouts (3^unlocked-pads, no swaps),
 * runs the fixed-step simulation, checks the level's acceptance test (§2.3),
 * replays the reference solution (with a timing-tolerance sweep for hot-swap
 * levels), and prints a hearts-remaining table. Exits non-zero if ANY
 * acceptance test fails, per spec.
 */
import { createSim, buildPath } from '../src/game/simulation.js';
import { TURRETS, ENEMIES } from '../src/config/tuning.js';
import { loadWaypoints, loadPads } from '../src/config/calibration.js';
import { LEVELS } from '../src/config/levels.js';

const DT = 1 / 60;
const MAX_SIM_SECONDS = 300;

const path = buildPath(loadWaypoints());
const padPositions = loadPads();

function enumerateStaticLoadouts(padIds, types = ['pulse', 'cryo', 'cannon']) {
  const combos = [];
  (function rec(i, cur) {
    if (i === padIds.length) { combos.push({ ...cur }); return; }
    for (const t of types) { cur[padIds[i]] = t; rec(i + 1, cur); }
  })(0, {});
  return combos;
}

function runStatic(level, initialTypes) {
  const sim = createSim(level, path, padPositions, TURRETS, ENEMIES);
  for (const [padId, type] of Object.entries(initialTypes)) sim.input({ t: 'swap', pad: Number(padId), type });
  sim.step(DT); sim.drainEvents();
  sim.input({ t: 'start' });
  for (let t = 0; t < MAX_SIM_SECONDS; t += DT) {
    sim.step(DT);
    sim.drainEvents();
    if (sim._state.phase === 'VICTORY' || sim._state.phase === 'DEFEAT') return sim._state.hearts;
  }
  return sim._state.hearts; // TIMEOUT treated as whatever hearts remain (should not happen if levels end)
}

/** Replay a scripted reference solution, optionally shifting every swap's timing by `offsetSec`. */
function runReference(level, offsetSec = 0) {
  const sim = createSim(level, path, padPositions, TURRETS, ENEMIES);
  const script = level.reference
    .map((r) => ({ at: r.t === 0 ? 0 : r.t + offsetSec, cmd: { t: 'swap', pad: r.pad, type: r.type } }))
    .sort((a, b) => a.at - b.at);
  sim.step(DT); sim.drainEvents();
  sim.input({ t: 'start' });
  let i = 0;
  for (let t = 0; t < MAX_SIM_SECONDS; t += DT) {
    while (i < script.length && script[i].at <= t) { sim.input(script[i].cmd); i++; }
    sim.step(DT); sim.drainEvents();
    if (sim._state.phase === 'VICTORY' || sim._state.phase === 'DEFEAT') return sim._state.hearts;
  }
  return sim._state.hearts;
}

let anyFailed = false;
console.log('AEGIS-AR balance harness\n' + '='.repeat(60));

for (const level of LEVELS) {
  console.log(`\nLVL${String(level.id).padStart(2, '0')} ${level.title}`);
  const combos = enumerateStaticLoadouts(level.pads);
  let maxHearts = -1;
  let anyReach3 = false;
  const specificTypeResults = {};

  for (const combo of combos) {
    const hearts = runStatic(level, combo);
    if (hearts > maxHearts) maxHearts = hearts;
    if (hearts === 3) anyReach3 = true;
    if (level.accept?.noAllOf) {
      const t = level.accept.noAllOf.type;
      if (Object.values(combo).every((v) => v === t)) specificTypeResults[t] = hearts;
    }
  }
  console.log(`  static loadouts checked: ${combos.length}, best hearts: ${maxHearts}`);

  let levelOk = true;
  if (level.accept?.noAllOf) {
    const { type, minHearts } = level.accept.noAllOf;
    const h = specificTypeResults[type];
    const ok = h < minHearts;
    console.log(`  acceptance [no all-${type} reaches ${minHearts} hearts]: all-${type} got ${h} hearts -> ${ok ? 'PASS' : 'FAIL'}`);
    levelOk = levelOk && ok;
  }
  if (level.accept?.noStaticPerfect) {
    const ok = !anyReach3;
    console.log(`  acceptance [no static loadout reaches 3 hearts]: ${ok ? 'PASS' : 'FAIL'}${ok ? '' : ' (a static loadout reached 3 hearts)'}`);
    levelOk = levelOk && ok;
  }
  if (level.reference?.length) {
    const tol = level.accept?.minSwapToleranceSec ?? 0;
    const offsets = tol > 0 ? [-tol, 0, tol] : [0];
    const refResults = offsets.map((off) => [off, runReference(level, off)]);
    const refOk = refResults.every(([, h]) => h === 3);
    console.log(`  reference solution @ offsets [${offsets.join(', ')}]s: hearts = [${refResults.map(([, h]) => h).join(', ')}] -> ${refOk ? 'PASS' : 'FAIL'}`);
    levelOk = levelOk && refOk;
  }
  if (level.accept === null) {
    console.log('  (no strict static-failure gate; reference solution verified above)');
  }

  if (!levelOk) anyFailed = true;
}

console.log('\n' + '='.repeat(60));
console.log(anyFailed ? 'RESULT: FAIL — see failing gates above (and NOTES.md for known issues).' : 'RESULT: ALL GATES PASS');
process.exit(anyFailed ? 1 : 0);
