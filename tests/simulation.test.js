/**
 * AEGIS-AR simulation unit tests (Blueprint v2.2 §9.1).
 * Run with: node --test tests/simulation.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, buildPath, posAtProgress } from '../src/game/simulation.js';
import { TURRETS, ENEMIES } from '../src/config/tuning.js';
import { loadWaypoints, loadPads } from '../src/config/calibration.js';
import { LEVELS } from '../src/config/levels.js';
import { createStateMachine, States } from '../src/core/state.js';

const PATH = buildPath([{ x: -0.5, y: 0 }, { x: 0.5, y: 0 }]); // simple straight line, length 1.0
const PADS = { 0: { x: 0, y: 0.1 } };
// Sentinel spawn keeps simulation in PLAYING while unit tests manually seed enemies.
const SENTINEL_SPAWN = [{ t: 999, type: 'runner' }];

function level(overrides = {}) {
  return { pads: [0], spawns: SENTINEL_SPAWN, ...overrides };
}

test('path progress is monotonic and clamps at the ends', () => {
  assert.deepEqual(posAtProgress(PATH, -5), { x: -0.5, y: 0 });
  assert.deepEqual(posAtProgress(PATH, 999), { x: 0.5, y: 0 });
  const a = posAtProgress(PATH, 0.2), b = posAtProgress(PATH, 0.3);
  assert.ok(b.x > a.x, 'progressing further along the path must move forward, never backward');
});

test('targeting picks furthest path-progress enemy in range; ties resolve to lower id', () => {
  const sim = createSim(level({ pads: [0] }), PATH, PADS, TURRETS, ENEMIES);
  sim.input({ t: 'swap', pad: 0, type: 'pulse' });
  sim.step(1 / 60); sim.drainEvents();
  sim.input({ t: 'start' });
  // Manually seed two enemies at the same progress to exercise the tie-break.
  sim.step(1 / 60);
  sim._state.enemies.push(
    { id: 5, type: 'runner', hp: 85, maxHp: 85, speed: 0, radius: 0.016, armored: false, progress: 0.45, pos: { x: -0.05, y: 0 }, slowUntil: 0 },
    { id: 2, type: 'runner', hp: 85, maxHp: 85, speed: 0, radius: 0.016, armored: false, progress: 0.45, pos: { x: -0.05, y: 0 }, slowUntil: 0 },
  );
  sim.drainEvents();
  sim.step(1 / 60);
  const hitEvents = sim.drainEvents().filter((e) => e.type === 'hit');
  assert.ok(hitEvents.length > 0, 'pulse pad should have fired');
  assert.equal(hitEvents[0].enemy, 2, 'on a progress tie, the LOWER id must be targeted (D5)');
});

test('CRYO slow refreshes but never stacks (D4)', () => {
  const sim = createSim(level({ pads: [0] }), PATH, PADS, TURRETS, ENEMIES);
  sim.input({ t: 'swap', pad: 0, type: 'cryo' });
  sim.step(1 / 60); sim.drainEvents();
  sim.input({ t: 'start' });
  sim.step(1 / 60);
  sim._state.enemies.push({ id: 1, type: 'runner', hp: 85, maxHp: 85, speed: 0, radius: 0.016, armored: false, progress: 0.45, pos: { x: -0.05, y: 0 }, slowUntil: 0 });
  sim.drainEvents();
  sim.step(1 / 60);
  const firstSlowUntil = sim._state.enemies[0].slowUntil;
  assert.ok(firstSlowUntil > sim._state.time, 'enemy should be slowed');
  // Step forward past pulseInterval (0.65s = 39 ticks) and let CRYO tick again before the first
  // slow (2.2s) expires — it must REFRESH the duration, not add a second stacked instance.
  for (let i = 0; i < 42; i++) sim.step(1 / 60);
  const refreshedSlowUntil = sim._state.enemies[0].slowUntil;
  assert.ok(refreshedSlowUntil > firstSlowUntil, 'a second CRYO tick should refresh (extend) slowUntil');
});

test('armor multiplier only applies to armored targets', () => {
  const sim = createSim(level({ pads: [0] }), PATH, PADS, TURRETS, ENEMIES);
  sim.input({ t: 'swap', pad: 0, type: 'pulse' });
  sim.step(1 / 60); sim.drainEvents();
  sim.input({ t: 'start' });
  sim.step(1 / 60);
  sim._state.enemies.push({ id: 1, type: 'breaker', hp: 280, maxHp: 280, speed: 0, radius: 0.022, armored: true, progress: 0.45, pos: { x: -0.05, y: 0 }, slowUntil: 0 });
  sim.drainEvents();
  sim.step(1 / 60);
  const hit = sim.drainEvents().find((e) => e.type === 'hit');
  assert.equal(hit.dmg, TURRETS.pulse.damage * TURRETS.pulse.armorMul, 'PULSE damage vs an armored target must apply armorMul');
});

test('per-pad reconfiguration downtime blocks firing until it elapses (D1)', () => {
  const sim = createSim(level({ pads: [0] }), PATH, PADS, TURRETS, ENEMIES);
  sim.input({ t: 'swap', pad: 0, type: 'pulse' });
  sim.step(1 / 60); sim.drainEvents();
  sim.input({ t: 'start' });
  sim.step(1 / 60);
  sim.input({ t: 'swap', pad: 0, type: 'cannon' }); // mid-wave swap -> 1.5s downtime
  sim._state.enemies.push({ id: 1, type: 'runner', hp: 85, maxHp: 85, speed: 0, radius: 0.016, armored: false, progress: 0.45, pos: { x: -0.05, y: 0 }, slowUntil: 0 });
  sim.step(1 / 60);
  sim.drainEvents();
  let firedEarly = false;
  for (let i = 0; i < 60; i++) { sim.step(1 / 60); if (sim.drainEvents().some((e) => e.type === 'fire')) firedEarly = true; } // ~1.0s, still within 1.5s downtime
  assert.equal(firedEarly, false, 'pad must not fire while reconfig > 0');
  let firedLater = false;
  for (let i = 0; i < 60; i++) { sim.step(1 / 60); if (sim.drainEvents().some((e) => e.type === 'fire')) firedLater = true; } // past 1.5s total
  assert.equal(firedLater, true, 'pad should fire again once reconfig has elapsed');
});

test('PREP / non-PLAYING phases freeze all timers', () => {
  const sim = createSim(level({ pads: [0], spawns: [{ t: 0, type: 'runner' }] }), PATH, PADS, TURRETS, ENEMIES);
  sim.input({ t: 'swap', pad: 0, type: 'pulse' });
  for (let i = 0; i < 120; i++) sim.step(1 / 60); // still in PREP, never sent 'start'
  assert.equal(sim._state.time, 0, 'time must not advance before START WAVE (D6)');
  assert.equal(sim._state.enemies.length, 0, 'nothing should spawn before START WAVE');
});

test('CANNON geometry: a shell resolves at the target\'s position at fire time (no lead)', () => {
  const sim = createSim(level({ pads: [0] }), PATH, PADS, TURRETS, ENEMIES);
  sim.input({ t: 'swap', pad: 0, type: 'cannon' });
  sim.step(1 / 60); sim.drainEvents();
  sim.input({ t: 'start' });
  sim.step(1 / 60);
  sim._state.enemies.push({ id: 1, type: 'runner', hp: 85, maxHp: 85, speed: 0.105, radius: 0.016, armored: false, progress: 0.45, pos: posAtProgress(PATH, 0.45), slowUntil: 0 });
  sim.drainEvents();
  sim.step(1 / 60);
  const proj = sim._state.projectiles[0];
  assert.ok(proj, 'a cannon shell should have been fired');
  const expectedAtFire = { ...sim._state.enemies[0].pos };
  assert.deepEqual(proj.targetPos, expectedAtFire, 'shell target must be frozen at the position at fire time');
  sim.step(1 / 60);
  assert.deepEqual(proj.targetPos, expectedAtFire, 'shell target must remain frozen as enemy keeps moving');
});

test('a locked pad (padUnlocks) rejects swaps before its unlock time, including during PREP', () => {
  // A spawn far in the future keeps the phase at PLAYING (an empty spawn queue victory-checks as
  // immediately won, which freezes time) without anything actually reaching the pad in range.
  const sim = createSim(level({ pads: [0], spawns: [{ t: 999, type: 'runner' }], padUnlocks: { 0: 5 } }), PATH, PADS, TURRETS, ENEMIES);
  sim.input({ t: 'swap', pad: 0, type: 'pulse' }); // attempted during PREP, time=0 < unlockAt=5
  sim.step(1 / 60);
  let events = sim.drainEvents();
  assert.ok(events.some((e) => e.type === 'swapRejectedLocked'), 'swap during PREP on a locked pad must be rejected');
  assert.equal(sim._state.pads[0].type, null, 'locked pad must stay untyped after a rejected PREP swap');

  sim.input({ t: 'start' });
  sim.step(1 / 60);
  sim.drainEvents();
  sim.input({ t: 'swap', pad: 0, type: 'pulse' }); // still well before t=5
  for (let i = 0; i < 60; i++) sim.step(1 / 60); // ~1s of PLAYING time
  events = sim.drainEvents();
  assert.equal(sim._state.pads[0].type, null, 'swap before unlockAt must still be rejected once PLAYING');

  for (let i = 0; i < 300; i++) sim.step(1 / 60); // advance past t=5 with no pending input
  sim.input({ t: 'swap', pad: 0, type: 'pulse' }); // now past t=5
  sim.step(1 / 60); // apply the queued input on the next tick
  events = sim.drainEvents();
  assert.equal(sim._state.pads[0].type, 'pulse', 'swap after unlockAt must be accepted');
});

test('simultaneous multi-breach clamps hearts at 0 and emits defeat once', () => {
  const sim = createSim(level({ pads: [0] }), PATH, PADS, TURRETS, ENEMIES);
  sim.input({ t: 'start' });
  sim.step(1 / 60);
  sim._state.hearts = 1;
  sim._state.enemies.push(
    { id: 1, type: 'runner', hp: 85, maxHp: 85, speed: 0.2, radius: 0.016, armored: false, progress: 0.999, pos: posAtProgress(PATH, 0.999), slowUntil: 0 },
    { id: 2, type: 'runner', hp: 85, maxHp: 85, speed: 0.2, radius: 0.016, armored: false, progress: 0.999, pos: posAtProgress(PATH, 0.999), slowUntil: 0 },
  );
  sim.drainEvents();
  sim.step(1 / 60);
  const events = sim.drainEvents();
  assert.equal(sim._state.hearts, 0, 'hearts must clamp at 0');
  assert.equal(sim._state.phase, 'DEFEAT');
  assert.equal(events.filter((e) => e.type === 'defeat').length, 1, 'defeat must emit only once');
});

test('calibration matches 8-waypoint orthogonal switchback and 4 pads within board bounds', () => {
  const wps = loadWaypoints();
  const pads = loadPads();
  assert.equal(wps.length, 8);
  assert.equal(Object.keys(pads).length, 4);
  for (const w of wps) {
    assert.ok(w.x >= -0.5 && w.x <= 0.5, 'waypoint x within board width');
    assert.ok(w.y >= -0.36 && w.y <= 0.36, 'waypoint y within board height');
  }
  for (let i = 0; i < wps.length - 1; i++) {
    const dx = Math.abs(wps[i + 1].x - wps[i].x);
    const dy = Math.abs(wps[i + 1].y - wps[i].y);
    assert.ok(dx < 1e-6 || dy < 1e-6, `segment ${i} must be axis-aligned orthogonal`);
  }
  assert.equal(LEVELS.length, 5);
});

test('state machine supports pause/resume and level replay transitions', () => {
  const sm = createStateMachine();
  assert.equal(sm.current, States.BOOT);
  sm.boot();
  sm.onTargetFoundFirstTime();
  sm.startPrep();
  sm.startWave();
  sm.requestPauseUser();
  assert.equal(sm.current, States.PAUSED_USER);
  sm.resumeFromUser();
  assert.equal(sm.current, States.PLAYING);
  sm.requestPauseLost();
  assert.equal(sm.current, States.PAUSED_LOST);
  sm.resumeFromLost();
  assert.equal(sm.current, States.PLAYING);
  sm.victory();
  assert.equal(sm.current, States.VICTORY);
  sm.startPrep();
  assert.equal(sm.current, States.PREP);
});
