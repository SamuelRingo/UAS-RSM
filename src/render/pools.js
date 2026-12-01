/**
 * AEGIS-AR object pools (Priority 3: visible PULSE laser beams, expanding
 * CRYO frost rings, CANNON splash shockwaves, and directional enemy meshes).
 *
 * All meshes are pre-allocated up front and reused — zero allocations during waves.
 */
import * as THREE from 'three';

const runnerGeo = new THREE.ConeGeometry(0.015, 0.032, 6);
runnerGeo.rotateZ(-Math.PI / 2); // point cone apex +X so rotation.z aligns with movement heading

const ENEMY_GEOMETRIES = {
  drone:   new THREE.IcosahedronGeometry(0.018, 0),
  runner:  runnerGeo,
  breaker: new THREE.BoxGeometry(0.032, 0.028, 0.03),
};
const ENEMY_MATERIALS = {
  drone:   new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.35 }),
  runner:  new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.35 }),
  breaker: new THREE.MeshStandardMaterial({ color: 0xa855f7, emissive: 0x6b21a8, emissiveIntensity: 0.35, metalness: 0.45, roughness: 0.45 }),
};

const PROJECTILE_POOL_SIZE = 32;
const ENEMY_POOL_SIZE = 32;
const SPARK_POOL_SIZE = 64;
const BEAM_FLASH_POOL_SIZE = 16;
const BEAM_LINE_POOL_SIZE = 16;
const SHOCKWAVE_POOL_SIZE = 16;
const BLOB_SHADOW_POOL_SIZE = ENEMY_POOL_SIZE;

const SPARK_LIFETIME_SEC = 0.24;
const BEAM_FLASH_LIFETIME_SEC = 0.14;
const BEAM_LINE_LIFETIME_SEC = 0.13;
const SHOCKWAVE_LIFETIME_SEC = 0.28;

function makeEnemyMeshPool(boardRoot) {
  const pool = [];
  for (let i = 0; i < ENEMY_POOL_SIZE; i++) {
    const byType = {};
    for (const type of Object.keys(ENEMY_GEOMETRIES)) {
      const mesh = new THREE.Mesh(ENEMY_GEOMETRIES[type], ENEMY_MATERIALS[type]);
      mesh.visible = false;
      mesh.castShadow = true;
      boardRoot.add(mesh);
      byType[type] = mesh;
    }
    pool.push({ byType, inUse: false, enemyId: null, activeType: null, prevX: null, prevY: null });
  }
  return pool;
}

function makeProjectilePool(boardRoot) {
  const geo = new THREE.SphereGeometry(0.0085, 8, 8);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffb74d,
    emissive: 0xff5722,
    emissiveIntensity: 1.0,
  });
  const pool = [];
  for (let i = 0; i < PROJECTILE_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    boardRoot.add(mesh);
    pool.push({ mesh, inUse: false, projId: null });
  }
  return { pool, dispose: () => { geo.dispose(); mat.dispose(); } };
}

function makeSparkPool(boardRoot) {
  const geo = new THREE.SphereGeometry(0.0055, 6, 6);
  const baseMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true });
  const pool = [];
  for (let i = 0; i < SPARK_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, baseMat.clone());
    mesh.visible = false;
    boardRoot.add(mesh);
    pool.push({ mesh, age: 0, active: false });
  }
  return { pool, dispose: () => { geo.dispose(); baseMat.dispose(); pool.forEach((s) => s.mesh.material.dispose()); } };
}

function makeBeamFlashPool(boardRoot) {
  const geo = new THREE.RingGeometry(0.012, 0.026, 20);
  const baseMat = new THREE.MeshBasicMaterial({ color: 0x60e8ff, transparent: true, side: THREE.DoubleSide });
  const pool = [];
  for (let i = 0; i < BEAM_FLASH_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, baseMat.clone());
    mesh.visible = false;
    boardRoot.add(mesh);
    pool.push({ mesh, age: 0, active: false, expand: false });
  }
  return { pool, dispose: () => { geo.dispose(); baseMat.dispose(); pool.forEach((s) => s.mesh.material.dispose()); } };
}

/** Pre-allocated 3D laser beams connecting PULSE turrets to their targets. */
function makeBeamLinePool(boardRoot) {
  const geo = new THREE.CylinderGeometry(0.0028, 0.0028, 1.0, 6);
  geo.rotateZ(Math.PI / 2); // align cylinder axis along +X
  const baseMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.95,
  });
  const pool = [];
  for (let i = 0; i < BEAM_LINE_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, baseMat.clone());
    mesh.visible = false;
    boardRoot.add(mesh);
    pool.push({ mesh, age: 0, active: false });
  }
  return { pool, dispose: () => { geo.dispose(); baseMat.dispose(); pool.forEach((s) => s.mesh.material.dispose()); } };
}

/** Pre-allocated expanding shockwave rings (CANNON splash & CRYO pulse wave). */
function makeShockwavePool(boardRoot) {
  const geo = new THREE.RingGeometry(0.014, 0.022, 24);
  const baseMat = new THREE.MeshBasicMaterial({
    color: 0xf87171,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const pool = [];
  for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, baseMat.clone());
    mesh.visible = false;
    boardRoot.add(mesh);
    pool.push({ mesh, age: 0, active: false, maxScale: 3.2 });
  }
  return { pool, dispose: () => { geo.dispose(); baseMat.dispose(); pool.forEach((s) => s.mesh.material.dispose()); } };
}

const HP_BAR_WIDTH = 0.036;
function makeHpBarPool(boardRoot) {
  const bgGeo = new THREE.PlaneGeometry(HP_BAR_WIDTH, 0.0045);
  const fgGeo = new THREE.PlaneGeometry(HP_BAR_WIDTH, 0.0035);
  const bgMat = new THREE.MeshBasicMaterial({ color: 0x0b1118, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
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

function makeSlowRingPool(boardRoot) {
  const geo = new THREE.RingGeometry(0.019, 0.026, 18);
  const mat = new THREE.MeshBasicMaterial({ color: 0x60e8ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const pool = [];
  for (let i = 0; i < ENEMY_POOL_SIZE; i++) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    boardRoot.add(mesh);
    pool.push({ mesh, inUse: false, enemyId: null });
  }
  return { pool, dispose: () => { geo.dispose(); mat.dispose(); } };
}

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
  const beamLineHandle = makeBeamLinePool(boardRoot);
  const shockwaveHandle = makeShockwavePool(boardRoot);
  const hpBarHandle = makeHpBarPool(boardRoot);
  const slowRingHandle = makeSlowRingPool(boardRoot);
  const blobShadowHandle = tier === 'LOW' ? makeBlobShadowPool(boardRoot) : null;

  const projectilePool = projectileHandle.pool;
  const sparkPool = sparkHandle.pool;
  const beamFlashPool = beamFlashHandle.pool;
  const beamLinePool = beamLineHandle.pool;
  const shockwavePool = shockwaveHandle.pool;
  const hpBarPool = hpBarHandle.pool;
  const slowRingPool = slowRingHandle.pool;
  const blobShadowPool = blobShadowHandle ? blobShadowHandle.pool : null;

  function syncFromSnapshot(snapshot) {
    const liveIds = new Set(snapshot.enemies.map((e) => e.id));
    for (const slot of enemyPool) {
      if (slot.inUse && !liveIds.has(slot.enemyId)) {
        slot.byType[slot.activeType].visible = false;
        slot.inUse = false;
        slot.enemyId = null;
        slot.activeType = null;
        slot.prevX = null;
        slot.prevY = null;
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
        if (!slot) continue;
        slot.inUse = true;
        slot.enemyId = enemy.id;
        slot.activeType = enemy.type;
        slot.prevX = enemy.pos.x;
        slot.prevY = enemy.pos.y;
        slot.byType[enemy.type].visible = true;
      }
      const mesh = slot.byType[slot.activeType];

      // Orient runners & breakers along their travel vector
      const dx = enemy.pos.x - (slot.prevX ?? enemy.pos.x);
      const dy = enemy.pos.y - (slot.prevY ?? enemy.pos.y);
      if (Math.hypot(dx, dy) > 1e-5) {
        mesh.rotation.z = Math.atan2(dy, dx);
      }
      if (enemy.type === 'drone') {
        mesh.rotation.z += 0.04;
      }
      slot.prevX = enemy.pos.x;
      slot.prevY = enemy.pos.y;

      mesh.position.set(enemy.pos.x, enemy.pos.y, 0.022);

      // HP bar
      let hpSlot = hpBarPool.find((s) => s.inUse && s.enemyId === enemy.id);
      if (!hpSlot) {
        hpSlot = hpBarPool.find((s) => !s.inUse);
        if (hpSlot) { hpSlot.inUse = true; hpSlot.enemyId = enemy.id; }
      }
      if (hpSlot) {
        const ratio = Math.max(0, Math.min(1, enemy.hp / enemy.maxHp));
        hpSlot.group.visible = ratio < 0.999;
        hpSlot.group.position.set(enemy.pos.x, enemy.pos.y + 0.024, 0.05);
        hpSlot.fg.scale.x = Math.max(0.01, ratio);
        hpSlot.fg.position.x = -HP_BAR_WIDTH * (1 - ratio) * 0.5;
        hpSlot.fg.material.color.setHex(ratio > 0.5 ? 0x10b981 : (ratio > 0.25 ? 0xf59e0b : 0xef4444));
      }

      // CRYO slow ring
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
        if (blob) blob.mesh.position.set(enemy.pos.x, enemy.pos.y, 0.002);
      }
    }

    // --- projectiles (CANNON shells) ---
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
      const originPad = padById.get(proj.padId);
      const ox = originPad ? originPad.pos.x : proj.targetPos.x;
      const oy = originPad ? originPad.pos.y : proj.targetPos.y;
      const x = ox + (proj.targetPos.x - ox) * t;
      const y = oy + (proj.targetPos.y - oy) * t;
      slot.mesh.position.set(x, y, 0.026 + 0.022 * Math.sin(Math.PI * t));
    }
  }

  function spawnSpark(pos) {
    const slot = sparkPool.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.mesh.visible = true;
    slot.mesh.scale.setScalar(1.25);
    slot.mesh.position.set(pos.x, pos.y, 0.02);
    slot.mesh.material.opacity = 1;
  }

  function spawnBeamFlash(padPos, expand = false) {
    const slot = beamFlashPool.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.expand = expand;
    slot.mesh.visible = true;
    slot.mesh.scale.setScalar(1.0);
    slot.mesh.position.set(padPos.x, padPos.y, 0.015);
    slot.mesh.material.color.setHex(expand ? 0x60e8ff : 0x38bdf8);
    slot.mesh.material.opacity = 1;
  }

  /** Renders a visible 3D laser beam between a firing PULSE turret and its target. */
  function spawnLaserBeam(fromPos, toPos) {
    if (!fromPos || !toPos) return;
    const slot = beamLinePool.find((s) => !s.active);
    if (!slot) return;
    const dx = toPos.x - fromPos.x;
    const dy = toPos.y - fromPos.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-4) return;

    slot.active = true;
    slot.age = 0;
    slot.mesh.visible = true;
    slot.mesh.position.set((fromPos.x + toPos.x) * 0.5, (fromPos.y + toPos.y) * 0.5, 0.032);
    slot.mesh.rotation.z = Math.atan2(dy, dx);
    slot.mesh.scale.set(dist, 1.0, 1.0);
    slot.mesh.material.opacity = 1;
  }

  /** Renders an expanding shockwave ring (CANNON explosion or CRYO frost pulse). */
  function spawnShockwave(pos, colorHex = 0xf87171, maxScale = 3.2) {
    if (!pos) return;
    const slot = shockwavePool.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.maxScale = maxScale;
    slot.mesh.visible = true;
    slot.mesh.position.set(pos.x, pos.y, 0.012);
    slot.mesh.scale.setScalar(0.6);
    slot.mesh.material.color.setHex(colorHex);
    slot.mesh.material.opacity = 0.95;
  }

  function tickFX(dt) {
    for (const slot of sparkPool) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= SPARK_LIFETIME_SEC) { slot.active = false; slot.mesh.visible = false; continue; }
      const p = slot.age / SPARK_LIFETIME_SEC;
      slot.mesh.scale.setScalar(1.25 - p * 0.6);
      slot.mesh.material.opacity = 1 - p;
    }
    for (const slot of beamFlashPool) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= BEAM_FLASH_LIFETIME_SEC) { slot.active = false; slot.mesh.visible = false; continue; }
      const p = slot.age / BEAM_FLASH_LIFETIME_SEC;
      if (slot.expand) slot.mesh.scale.setScalar(1 + p * 3.8);
      slot.mesh.material.opacity = 1 - p;
    }
    for (const slot of beamLinePool) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= BEAM_LINE_LIFETIME_SEC) { slot.active = false; slot.mesh.visible = false; continue; }
      const p = slot.age / BEAM_LINE_LIFETIME_SEC;
      slot.mesh.scale.y = 1.2 - p * 0.8;
      slot.mesh.scale.z = 1.2 - p * 0.8;
      slot.mesh.material.opacity = 1 - p;
    }
    for (const slot of shockwavePool) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= SHOCKWAVE_LIFETIME_SEC) { slot.active = false; slot.mesh.visible = false; continue; }
      const p = slot.age / SHOCKWAVE_LIFETIME_SEC;
      slot.mesh.scale.setScalar(0.6 + p * (slot.maxScale - 0.6));
      slot.mesh.material.opacity = (1 - p) * 0.9;
    }
  }

  function dispose() {
    projectileHandle.dispose();
    sparkHandle.dispose();
    beamFlashHandle.dispose();
    beamLineHandle.dispose();
    shockwaveHandle.dispose();
    hpBarHandle.dispose();
    slowRingHandle.dispose();
    if (blobShadowHandle) blobShadowHandle.dispose();
  }

  return {
    enemyPool, projectilePool, sparkPool, beamFlashPool, beamLinePool, shockwavePool,
    hpBarPool, slowRingPool, blobShadowPool,
    syncFromSnapshot, spawnSpark, spawnBeamFlash, spawnLaserBeam, spawnShockwave, tickFX, dispose,
  };
}
