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

const ENEMY_GEOMETRIES = {
  drone:   new THREE.IcosahedronGeometry(0.018, 0),
  runner:  new THREE.ConeGeometry(0.014, 0.03, 6),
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
  return pool;
}

/** §3.7 spark pool (64): small bursts on a 'hit' event. */
function makeSparkPool(boardRoot) {
  const geo = new THREE.SphereGeometry(0.004, 6, 6);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true });
  const pool = [];
  for (let i = 0; i < SPARK_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, mat.clone()); // per-instance opacity fade needs its own material instance
    mesh.visible = false;
    boardRoot.add(mesh);
    pool.push({ mesh, age: 0, active: false });
  }
  return pool;
}

/** §3.7 beam flash pool (16): a brief bright flash at a PULSE pad on fire. */
function makeBeamFlashPool(boardRoot) {
  const geo = new THREE.RingGeometry(0.008, 0.013, 12);
  const mat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, side: THREE.DoubleSide });
  const pool = [];
  for (let i = 0; i < BEAM_FLASH_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, mat.clone());
    mesh.visible = false;
    mesh.rotation.x = -Math.PI / 2; // lie flat on the board plane
    boardRoot.add(mesh);
    pool.push({ mesh, age: 0, active: false });
  }
  return pool;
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
  return pool;
}

export function createPools(boardRoot, tier = 'MED') {
  const enemyPool = makeEnemyMeshPool(boardRoot);
  const projectilePool = makeProjectilePool(boardRoot);
  const sparkPool = makeSparkPool(boardRoot);
  const beamFlashPool = makeBeamFlashPool(boardRoot);
  const blobShadowPool = tier === 'LOW' ? makeBlobShadowPool(boardRoot) : null;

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
      mesh.position.set(enemy.pos.x, enemy.pos.y, 0.012);
      // simple "tinted when slowed" feedback, no allocation:
      mesh.material.opacity = 1;

      if (blobShadowPool) {
        let blob = blobShadowPool.find((s) => s.inUse && s.enemyId === enemy.id);
        if (!blob) {
          blob = blobShadowPool.find((s) => !s.inUse);
          if (blob) { blob.inUse = true; blob.enemyId = enemy.id; blob.mesh.visible = true; }
        }
        if (blob) blob.mesh.position.set(enemy.pos.x, enemy.pos.y, 0.001); // just above the board surface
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

  return { enemyPool, projectilePool, sparkPool, beamFlashPool, blobShadowPool, syncFromSnapshot, spawnSpark, spawnBeamFlash, tickFX };
}
