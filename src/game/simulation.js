/**
 * AEGIS-AR pure simulation module (Blueprint v2.2, §3.3 contract).
 *
 * NO DOM. NO Three.js. NO timers. Fixed-timestep, deterministic (D8).
 * This exact file is run by both the browser (via main.js) and the
 * headless balance harness (tools/balance.mjs) — do not add any
 * browser- or Node-only API here.
 *
 * Usage contract:
 *   const sim = createSim(levelDef, path, padPositions, TURRETS, ENEMIES);
 *   sim.input({ t: 'swap', pad: 1, type: 'cannon' });
 *   sim.step(1/60);
 *   const events = sim.drainEvents();
 *   const view = sim.snapshot();
 *
 * DEVIATION from the v2.2 text (not in the original spec, added during balance
 * work — see NOTES.md "LVL05"): a pad may declare `padUnlocks[padId] = seconds`
 * on the level def. Before that many seconds of PLAYING-phase time have
 * elapsed, swap commands targeting that pad are silently rejected (emits
 * 'swapRejectedLocked') and the pad stays inert (type stays null). Because PREP
 * time is always 0, a locked pad cannot receive a type during PREP either — so
 * a true zero-further-input ("static") run can never give it a type at all.
 * This is what makes LVL05 require a genuine swap instead of a lucky timing
 * coincidence. Omit `padUnlocks` (or set it to 0) for a pad with no such gate.
 *
 * DEVIATION (Phase 3, additive only — does not change any existing field or
 * the balance harness's pass/fail logic): 'fire' events now also carry `pos`
 * (the firing pad's position) and 'hit' events carry `pos` (the hit enemy's
 * position at the moment of the hit). render/pools.js's spark/beam-flash FX
 * (§3.7) consume these; nothing in tools/balance.mjs or the unit tests reads
 * or depends on event shape beyond the fields they already asserted on, so
 * this is safe to add without re-verifying the balance suite's pass/fail.
 */

export const RECONFIG_SECONDS = 1.5; // D1: per-pad downtime on swap

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Build a polyline path from ordered waypoints; returns total length + segment table. */
export function buildPath(waypoints) {
  const segs = [];
  let total = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i], b = waypoints[i + 1];
    const len = dist(a, b);
    segs.push({ a, b, len, start: total });
    total += len;
  }
  return { waypoints, segs, total };
}

/** Map path progress (0..path.total) to a board-unit {x,y} position. */
export function posAtProgress(path, p) {
  if (p <= 0) return { ...path.waypoints[0] };
  if (p >= path.total) return { ...path.waypoints[path.waypoints.length - 1] };
  for (const s of path.segs) {
    if (p <= s.start + s.len) {
      const t = (p - s.start) / s.len;
      return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t };
    }
  }
  return { ...path.waypoints[path.waypoints.length - 1] };
}

/**
 * Create a simulation instance for one level.
 * @param levelDef  { pads:[padId,...], spawns:[{t,type},...] }  (Appendix A shape, minus metadata)
 * @param path      result of buildPath()
 * @param padPositions  { [padId]: {x,y} }  board-unit pad coordinates (from calibration.js)
 * @param TURRETS   turret stat table (tuning.js)
 * @param ENEMIES   enemy stat table (tuning.js)
 */
export function createSim(levelDef, path, padPositions, TURRETS, ENEMIES) {
  const state = {
    time: 0,
    phase: 'PREP', // BOOT/SCANNING/TITLE are UI-layer states; the sim starts at PREP (D6)
    hearts: 3,
    nextEnemyId: 1,
    nextProjId: 1,
    enemies: [],
    projectiles: [],
    pads: levelDef.pads.map((id) => ({
      id, pos: padPositions[id], type: null, cooldown: 0, reconfig: 0, cryoTimer: 0,
      unlockAt: (levelDef.padUnlocks && levelDef.padUnlocks[id]) || 0,
    })),
    spawnQueue: levelDef.spawns.map((s) => ({ ...s })).sort((a, b) => a.t - b.t),
    spawnIdx: 0,
    events: [],
  };
  const inputQueue = [];

  function emit(type, data) { state.events.push({ type, t: state.time, ...data }); }
  function input(cmd) { inputQueue.push(cmd); }

  function applyInputs() {
    for (const cmd of inputQueue) {
      if (cmd.t === 'swap') {
        if (state.phase === 'VICTORY' || state.phase === 'DEFEAT') continue;
        if (!TURRETS[cmd.type]) continue;
        const pad = state.pads.find((p) => p.id === cmd.pad);
        if (!pad) continue;
        if (state.time < pad.unlockAt) {
          emit('swapRejectedLocked', { pad: pad.id });
          continue;
        }
        if (pad.type === cmd.type) continue; // D2: no-op re-selecting the same type
        pad.type = cmd.type;
        pad.cooldown = 0;
        pad.cryoTimer = 0;
        // D6: swaps during PREP are free and instant; mid-wave swaps incur downtime (D1).
        pad.reconfig = state.phase === 'PREP' ? 0 : RECONFIG_SECONDS;
        emit('swapStart', { pad: pad.id, type: cmd.type });
      } else if (cmd.t === 'start' && state.phase === 'PREP') {
        state.phase = 'PLAYING';
        emit('waveStart', {});
      }
    }
    inputQueue.length = 0;
  }

  function armoredMul(weapon, enemy) {
    return enemy.armored ? weapon.armorMul : 1.0;
  }

  // D5: target the enemy furthest along the path (not nearest in space) within range; ties -> lower id.
  function furthestInRange(cx, cy, range) {
    let best = null, bestProg = -1;
    for (const e of state.enemies) {
      if (dist({ x: cx, y: cy }, e.pos) <= range) {
        if (e.progress > bestProg || (e.progress === bestProg && e.id < (best ? best.id : Infinity))) {
          best = e; bestProg = e.progress;
        }
      }
    }
    return best;
  }

  function step(dt) {
    applyInputs();
    if (state.phase !== 'PLAYING') return; // D6/D7: PREP and PAUSED_* freeze the whole simulation
    state.time += dt;

    // --- spawns ---
    while (state.spawnIdx < state.spawnQueue.length && state.spawnQueue[state.spawnIdx].t <= state.time) {
      const s = state.spawnQueue[state.spawnIdx++];
      const base = ENEMIES[s.type];
      state.enemies.push({
        id: state.nextEnemyId++, type: s.type, hp: base.hp, maxHp: base.hp,
        speed: base.speed, radius: base.radius, armored: base.armored,
        progress: 0, pos: posAtProgress(path, 0), slowUntil: 0,
      });
      emit('spawn', { enemyType: s.type });
    }

    // --- movement ---
    for (const e of state.enemies) {
      const slowed = state.time < e.slowUntil;
      const spd = slowed ? e.speed * TURRETS.cryo.slowMul : e.speed;
      e.progress += spd * dt;
      e.pos = posAtProgress(path, e.progress);
    }

    // --- breach / core integrity (§2.5) ---
    state.enemies = state.enemies.filter((e) => {
      if (e.progress >= path.total) {
        if (state.phase === 'PLAYING') {
          state.hearts = Math.max(0, state.hearts - 1);
          emit('breach', { enemyType: e.type });
          if (state.hearts <= 0) {
            state.phase = 'DEFEAT';
            emit('defeat', {});
          }
        }
        return false;
      }
      return true;
    });
    if (state.phase !== 'PLAYING') return;

    // --- pads ---
    for (const pad of state.pads) {
      if (pad.reconfig > 0) {
        pad.reconfig -= dt;
        if (pad.reconfig <= 0) { pad.reconfig = 0; emit('swapEnd', { pad: pad.id }); }
        continue; // D1: offline while reconfiguring, no firing
      }
      if (!pad.type) continue;
      const w = TURRETS[pad.type];

      if (pad.type === 'pulse' || pad.type === 'cannon') {
        pad.cooldown -= dt;
        if (pad.cooldown <= 0) {
          const target = furthestInRange(pad.pos.x, pad.pos.y, w.range);
          if (target) {
            pad.cooldown = w.cooldown;
            if (pad.type === 'pulse') {
              // D3: PULSE bolts are fast enough to be treated as hitscan (no real lead-time to exploit).
              const dmg = w.damage * armoredMul(w, target);
              target.hp -= dmg;
              emit('fire', { pad: pad.id, kind: 'pulse', pos: { ...pad.pos } });
              emit('hit', { pad: pad.id, enemy: target.id, dmg, pos: { ...target.pos } });
            } else {
              // D3: CANNON fires at the target's position AT FIRE TIME, with no lead — a fast target
              // can walk out of the splash radius before the shell arrives (the intended "miss" case).
              const targetPos = { ...target.pos };
              const d = dist(pad.pos, targetPos);
              const travelTime = d / w.shellSpeed;
              state.projectiles.push({
                id: state.nextProjId++, kind: 'cannon', targetPos, travelTime, elapsed: 0,
                splashRadius: w.splashRadius, damage: w.damage, armorMul: w.armorMul, padId: pad.id,
              });
              emit('fire', { pad: pad.id, kind: 'cannon', pos: { ...pad.pos } });
            }
          }
        }
      } else if (pad.type === 'cryo') {
        pad.cryoTimer -= dt;
        if (pad.cryoTimer <= 0) {
          let any = false;
          for (const e of state.enemies) {
            if (dist(pad.pos, e.pos) <= w.auraRadius) {
              any = true;
              const dmg = w.damage * armoredMul(w, e);
              e.hp -= dmg;
              e.slowUntil = state.time + w.slowDuration; // D4: refresh, never stacks
              emit('hit', { pad: pad.id, enemy: e.id, dmg, pos: { ...e.pos } });
            }
          }
          if (any) {
            pad.cryoTimer = w.pulseInterval;
            emit('fire', { pad: pad.id, kind: 'cryo', pos: { ...pad.pos } });
          }
        }
      }
    }

    // --- projectile resolution ---
    state.projectiles = state.projectiles.filter((proj) => {
      proj.elapsed += dt;
      if (proj.elapsed < proj.travelTime) return true;
      let hitAny = false;
      for (const e of state.enemies) {
        if (dist(proj.targetPos, e.pos) <= proj.splashRadius + e.radius) {
          const dmg = proj.damage * (e.armored ? proj.armorMul : 1.0);
          e.hp -= dmg;
          hitAny = true;
          emit('hit', { pad: proj.padId, enemy: e.id, dmg, pos: { ...e.pos } });
        }
      }
      if (!hitAny) emit('miss', { pad: proj.padId });
      return false;
    });

    // --- deaths ---
    state.enemies = state.enemies.filter((e) => {
      if (e.hp <= 0) { emit('kill', { enemyType: e.type }); return false; }
      return true;
    });

    // --- victory ---
    if (state.phase === 'PLAYING' && state.spawnIdx >= state.spawnQueue.length && state.enemies.length === 0) {
      state.phase = 'VICTORY';
      emit('victory', {});
    }
  }

  function drainEvents() { const ev = state.events; state.events = []; return ev; }
  function snapshot() {
    return {
      time: state.time,
      phase: state.phase,
      hearts: state.hearts,
      remainingEnemies: (state.spawnQueue.length - state.spawnIdx) + state.enemies.length,
      totalEnemies: state.spawnQueue.length,
      pads: state.pads.map((p) => ({
        id: p.id,
        pos: { x: p.pos.x, y: p.pos.y },
        type: p.type,
        cooldown: p.cooldown,
        reconfig: p.reconfig,
        cryoTimer: p.cryoTimer,
        unlockAt: p.unlockAt,
      })),
      enemies: state.enemies.map((e) => ({
        id: e.id,
        type: e.type,
        hp: e.hp,
        maxHp: e.maxHp,
        speed: e.speed,
        radius: e.radius,
        armored: e.armored,
        progress: e.progress,
        pos: { x: e.pos.x, y: e.pos.y },
        slowUntil: e.slowUntil,
      })),
      projectiles: state.projectiles.map((pr) => ({
        id: pr.id,
        kind: pr.kind,
        targetPos: { x: pr.targetPos.x, y: pr.targetPos.y },
        travelTime: pr.travelTime,
        elapsed: pr.elapsed,
        padId: pr.padId,
      })),
    };
  }

  return { input, step, drainEvents, snapshot, _state: state };
}
