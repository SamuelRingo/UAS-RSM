/**
 * AEGIS-AR object pools (Blueprint v2.2 §3.7).
 *
 * "Pre-allocate pools: projectiles (32), sparks (64), beam flashes (16), enemy
 * HP bars (16). Hide and reuse; never create or destroy meshes during a wave."
 *
 * These pools are driven by sim.snapshot()/sim.drainEvents() each render
 * frame in main.js — they never read simulation.js's internals directly, only
 * its public output, keeping the render layer swappable per §3.3's contract.
 */
import * as THREE from 'three';

const runnerGeo = new THREE.ConeGeometry(0.014, 0.03, 6);
runnerGeo.rotateX(Math.PI / 2); // point cone apex +Z (upright off the XY board plane)

const ENEMY_GEOMETRIES = {
  drone:   new THREE.IcosahedronGeometry(0.018, 0),
  runner:  runnerGeo,
  breaker: new THREE.BoxGeometry(0.03, 0.03, 0.03),
};
const ENEMY_MATERIALS = {
  drone:   new THREE.MeshStandardMaterial({ color: 0xfacc15 }),
  runner:  new THREE.MeshStandardMaterial({ color: 0x38bdf8 }),
  breaker: new THREE.MeshStandardMaterial({ color: 0x9333ea, metalness: 0.4, roughness: 0.5 }),
};

const PROJECTILE_POOL_SIZE = 32; // §3.7
const ENEMY_POOL_SIZE = 32;      // generous headroom above the campaign's largest simultaneous count
const SPARK_POOL_SIZE = 64;      // §3.7
const BEAM_FLASH_POOL_SIZE = 16; // §3.7
const BLOB_SHADOW_POOL_SIZE = ENEMY_POOL_SIZE; // one potential blob per live enemy slot, LOW tier only

const SPARK_LIFETIME_SEC = 0.22;
const BEAM_FLASH_LIFETIME_SEC = 0.1;

function makeEnemyMeshPool(boardRoot) {
  const pool = [];
  for (let i = 0; i < ENEMY_POOL_SIZE; i++) {
    // Pre-create one mesh per enemy TYPE slot so swapping an entity's type never
    // allocates — just toggle visibility between the type-specific meshes.
    const byType = {};
    for (const type of Object.keys(ENEMY_GEOMETRIES)) {
      const mesh = new THREE.Mesh(ENEMY_GEOMETRIES[type], ENEMY_MATERIALS[type]);
      mesh.visible = false;
      mesh.castShadow = true;
      boardRoot.add(mesh);
      byType[type] = mesh;
    }
    pool.push({ byType, inUse: false, enemyId: null, activeType: null });
  }
  return pool;
}

function makeProjectilePool(boardRoot) {
  const geo = new THREE.SphereGeometry(0.006, 8, 8);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffaa33, emissive: 0xff6600, emissiveIntensity: 0.8 });
  const pool = [];
  for (let i = 0; i < PROJECTILE_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    boardRoot.add(mesh);
    pool.push({ mesh, inUse: false, projId: null });
  }
  return { pool, dispose: () => { geo.dispose(); mat.dispose(); } };
}

/** §3.7 spark pool (64): small bursts on a 'hit' event. */
function makeSparkPool(boardRoot) {
  const geo = new THREE.SphereGeometry(0.004, 6, 6);
  const baseMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true });
  const pool = [];
  for (let i = 0; i < SPARK_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, baseMat.clone()); // per-instance opacity fade needs its own material instance
    mesh.visible = false;
    boardRoot.add(mesh);
    pool.push({ mesh, age: 0, active: false });
  }
  return { pool, dispose: () => { geo.dispose(); baseMat.dispose(); pool.forEach((s) => s.mesh.material.dispose()); } };
}

/** §3.7 beam flash pool (16): a brief bright flash at a PULSE pad on fire. */
function makeBeamFlashPool(boardRoot) {
  const geo = new THREE.RingGeometry(0.012, 0.022, 16);
  const baseMat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, side: THREE.DoubleSide });
  const pool = [];
  for (let i = 0; i < BEAM_FLASH_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, baseMat.clone());
    mesh.visible = false;
    // RingGeometry already lies in the XY board plane (z = 0); do not rotate onto X.
    boardRoot.add(mesh);
    pool.push({ mesh, age: 0, active: false });
  }
  return { pool, dispose: () => { geo.dispose(); baseMat.dispose(); pool.forEach((s) => s.mesh.material.dispose()); } };
}

/** §3.7 pre-allocated enemy HP bars (hidden when full HP; zero per-frame allocation). */
const HP_BAR_WIDTH = 0.034;
function makeHpBarPool(boardRoot) {
  const bgGeo = new THREE.PlaneGeometry(HP_BAR_WIDTH, 0.004);
  const fgGeo = new THREE.PlaneGeometry(HP_BAR_WIDTH, 0.003);
  const bgMat = new THREE.MeshBasicMaterial({ color: 0x0b1118, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
  const fgMat = new THREE.MeshBasicMaterial({ color: 0x10b981, depthWrite: false, side: THREE.DoubleSide });
  const pool = [];
  for (let i = 0; i < ENEMY_POOL_SIZE; i++) {
    const group = new THREE.Group();
    const bg = new THREE.Mesh(bgGeo, bgMat);
    const fg = new THREE.Mesh(fgGeo, fgMat.clone());
    fg.position.z = 0.0005;
    group.add(bg, fg);
    group.visible = false;
    boardRoot.add(group);
    pool.push({ group, fg, inUse: false, enemyId: null });
  }
  return { pool, dispose: () => { bgGeo.dispose(); fgGeo.dispose(); bgMat.dispose(); fgMat.dispose(); pool.forEach((s) => s.fg.material.dispose()); } };
}

/** Pre-allocated cyan slow ring under enemies currently affected by CRYO. */
function makeSlowRingPool(boardRoot) {
  const geo = new THREE.RingGeometry(0.018, 0.024, 16);
  const mat = new THREE.MeshBasicMaterial({ color: 0x60e8ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
  const pool = [];
  for (let i = 0; i < ENEMY_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    boardRoot.add(mesh);
    pool.push({ mesh, inUse: false, enemyId: null });
  }
  return { pool, dispose: () => { geo.dispose(); mat.dispose(); } };
}

/** LOW-tier substitute for real shadow maps (§6, §1 cut-order: "cut shadow maps, use blob shadows"). */
function makeBlobShadowPool(boardRoot) {
  const geo = new THREE.CircleGeometry(0.02, 12);
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false });
  const pool = [];
  for (let i = 0; i < BLOB_SHADOW_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = -1;
    boardRoot.add(mesh);
    pool.push({ mesh, inUse: false, enemyId: null });
  }
  return { pool, dispose: () => { geo.dispose(); mat.dispose(); } };
}

export function createPools(boardRoot, tier = 'MED') {
  const enemyPool = makeEnemyMeshPool(boardRoot);
  const projectileHandle = makeProjectilePool(boardRoot);
  const sparkHandle = makeSparkPool(boardRoot);
  const beamFlashHandle = makeBeamFlashPool(boardRoot);
  const hpBarHandle = makeHpBarPool(boardRoot);
  const slowRingHandle = makeSlowRingPool(boardRoot);
  const blobShadowHandle = tier === 'LOW' ? makeBlobShadowPool(boardRoot) : null;

  const projectilePool = projectileHandle.pool;
  const sparkPool = sparkHandle.pool;
  const beamFlashPool = beamFlashHandle.pool;
  const hpBarPool = hpBarHandle.pool;
  const slowRingPool = slowRingHandle.pool;
  const blobShadowPool = blobShadowHandle ? blobShadowHandle.pool : null;

  /** Sync pooled meshes to the sim's current snapshot. Called once per RENDER frame, not per fixed step. */
  function syncFromSnapshot(snapshot) {
    // --- enemies ---
    const liveIds = new Set(snapshot.enemies.map((e) => e.id));
    // release slots whose enemy no longer exists
    for (const slot of enemyPool) {
      if (slot.inUse && !liveIds.has(slot.enemyId)) {
        slot.byType[slot.activeType].visible = false;
        slot.inUse = false;
        slot.enemyId = null;
        slot.activeType = null;
      }
    }
    for (const slot of hpBarPool) {
      if (slot.inUse && !liveIds.has(slot.enemyId)) {
        slot.group.visible = false;
        slot.inUse = false;
        slot.enemyId = null;
      }
    }
    for (const slot of slowRingPool) {
      if (slot.inUse && !liveIds.has(slot.enemyId)) {
        slot.mesh.visible = false;
        slot.inUse = false;
        slot.enemyId = null;
      }
    }
    if (blobShadowPool) {
      for (const slot of blobShadowPool) {
        if (slot.inUse && !liveIds.has(slot.enemyId)) {
          slot.mesh.visible = false;
          slot.inUse = false;
          slot.enemyId = null;
        }
      }
    }
    for (const enemy of snapshot.enemies) {
      let slot = enemyPool.find((s) => s.inUse && s.enemyId === enemy.id);
      if (!slot) {
        slot = enemyPool.find((s) => !s.inUse);
        if (!slot) continue; // pool exhausted — see NOTES.md if this ever fires in practice
        slot.inUse = true;
        slot.enemyId = enemy.id;
        slot.activeType = enemy.type;
        slot.byType[enemy.type].visible = true;
      }
      const mesh = slot.byType[slot.activeType];
      mesh.position.set(enemy.pos.x, enemy.pos.y, 0.022);

      // HP bar (shown whenever damaged)
      let hpSlot = hpBarPool.find((s) => s.inUse && s.enemyId === enemy.id);
      if (!hpSlot) {
        hpSlot = hpBarPool.find((s) => !s.inUse);
        if (hpSlot) { hpSlot.inUse = true; hpSlot.enemyId = enemy.id; }
      }
      if (hpSlot) {
        const ratio = Math.max(0, Math.min(1, enemy.hp / enemy.maxHp));
        hpSlot.group.visible = ratio < 0.999;
        hpSlot.group.position.set(enemy.pos.x, enemy.pos.y + 0.022, 0.048);
        hpSlot.fg.scale.x = Math.max(0.01, ratio);
        hpSlot.fg.position.x = -HP_BAR_WIDTH * (1 - ratio) * 0.5;
        hpSlot.fg.material.color.setHex(ratio > 0.5 ? 0x10b981 : (ratio > 0.25 ? 0xf59e0b : 0xef4444));
      }

      // CRYO slow ring feedback
      let slowSlot = slowRingPool.find((s) => s.inUse && s.enemyId === enemy.id);
      if (!slowSlot) {
        slowSlot = slowRingPool.find((s) => !s.inUse);
        if (slowSlot) { slowSlot.inUse = true; slowSlot.enemyId = enemy.id; }
      }
      if (slowSlot) {
        slowSlot.mesh.visible = snapshot.time < enemy.slowUntil;
        slowSlot.mesh.position.set(enemy.pos.x, enemy.pos.y, 0.006);
      }

      if (blobShadowPool) {
        let blob = blobShadowPool.find((s) => s.inUse && s.enemyId === enemy.id);
        if (!blob) {
          blob = blobShadowPool.find((s) => !s.inUse);
          if (blob) { blob.inUse = true; blob.enemyId = enemy.id; blob.mesh.visible = true; }
        }
        if (blob) blob.mesh.position.set(enemy.pos.x, enemy.pos.y, 0.002); // just above the board surface
      }
    }

    // --- projectiles ---
    const liveProjIds = new Set(snapshot.projectiles.map((p) => p.id));
    const padById = new Map(snapshot.pads.map((p) => [p.id, p]));
    for (const slot of projectilePool) {
      if (slot.inUse && !liveProjIds.has(slot.projId)) {
        slot.mesh.visible = false;
        slot.inUse = false;
        slot.projId = null;
      }
    }
    for (const proj of snapshot.projectiles) {
      let slot = projectilePool.find((s) => s.inUse && s.projId === proj.id);
      if (!slot) {
        slot = projectilePool.find((s) => !s.inUse);
        if (!slot) continue;
        slot.inUse = true;
        slot.projId = proj.id;
        slot.mesh.visible = true;
      }
      const t = Math.min(1, proj.elapsed / proj.travelTime);
      // Purely cosmetic: interpolate from the firing pad's position to the shell's frozen
      // targetPos (simulation.js already decided hit/miss at fire time — this never affects it).
      const originPad = padById.get(proj.padId);
      const ox = originPad ? originPad.pos.x : proj.targetPos.x;
      const oy = originPad ? originPad.pos.y : proj.targetPos.y;
      const x = ox + (proj.targetPos.x - ox) * t;
      const y = oy + (proj.targetPos.y - oy) * t;
      slot.mesh.position.set(x, y, 0.02 + 0.015 * Math.sin(Math.PI * t)); // small visual arc
    }
  }

  /** Fire-and-forget spark burst at a position, driven by a 'hit' sim event (main.js). */
  function spawnSpark(pos) {
    const slot = sparkPool.find((s) => !s.active);
    if (!slot) return; // pool exhausted at 64 concurrent — acceptable per §3.7's fixed budget
    slot.active = true;
    slot.age = 0;
    slot.mesh.visible = true;
    slot.mesh.position.set(pos.x, pos.y, 0.018);
    slot.mesh.material.opacity = 1;
  }

  /** Fire-and-forget ring flash at a pad, driven by a 'fire' (pulse) sim event (main.js). */
  function spawnBeamFlash(padPos) {
    const slot = beamFlashPool.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.mesh.visible = true;
    slot.mesh.position.set(padPos.x, padPos.y, 0.01);
    slot.mesh.material.opacity = 1;
  }

  /** Age and retire expired FX. Call once per render frame with the real frame delta. */
  function tickFX(dt) {
    for (const slot of sparkPool) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= SPARK_LIFETIME_SEC) { slot.active = false; slot.mesh.visible = false; continue; }
      slot.mesh.material.opacity = 1 - slot.age / SPARK_LIFETIME_SEC;
    }
    for (const slot of beamFlashPool) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= BEAM_FLASH_LIFETIME_SEC) { slot.active = false; slot.mesh.visible = false; continue; }
      slot.mesh.material.opacity = 1 - slot.age / BEAM_FLASH_LIFETIME_SEC;
    }
  }

  function dispose() {
    projectileHandle.dispose();
    sparkHandle.dispose();
    beamFlashHandle.dispose();
    hpBarHandle.dispose();
    slowRingHandle.dispose();
    if (blobShadowHandle) blobShadowHandle.dispose();
  }

  return { enemyPool, projectilePool, sparkPool, beamFlashPool, hpBarPool, slowRingPool, blobShadowPool, syncFromSnapshot, spawnSpark, spawnBeamFlash, tickFX, dispose };
}
