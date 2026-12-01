/**
 * AEGIS-AR board mesh construction (Blueprint v2.2 §3.5-§3.7, §4.6).
 *
 * Everything here lives INSIDE mindarThree.addAnchor(0).group ("boardRoot"
 * per §3.5) and is expressed in board units, where board width = 1.0 — the
 * SAME units calibration.js and simulation.js already use. No extra scale
 * factor is needed anywhere in this file; that is the one simplification
 * MindAR's own normalization gives us for free.
 *
 * §3.7 pooling rule applies here too: this module BUILDS geometry once at
 * level-load time; it must never be called again mid-wave.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'; // §3.1: this three version's merge fn name (see vendor/VENDOR.md)

const PAD_VISUAL_RADIUS = 0.03;     // small physical marker, distinct from the hit radius below
const PAD_HIT_RADIUS = 0.072;       // §3.8: oversized invisible tap target, ~21mm on paper
const TRENCH_HEIGHT = 0.008;        // §4.6
const TRENCH_WIDTH = 0.012;

/**
 * §8 "redundant encoding: turrets... differ by silhouette AND color, with
 * text labels, for color-blind players." Phase 1 only changed color
 * (setPadVisualState tinting one cylinder) — that alone fails this
 * requirement for a color-blind player. Phase 4 fixes it: one mesh per
 * turret type (+ an EMPTY placeholder), built once, toggled visible/hidden
 * exactly like pools.js already does for enemy types (same pattern, reused
 * rather than reinvented) so this still allocates nothing per frame.
 */
function buildPadTypeGeometry(type) {
  switch (type) {
    case 'pulse':  return new THREE.ConeGeometry(PAD_VISUAL_RADIUS * 0.8, 0.02, 8);       // spike — fast/direct
    case 'cryo':   return new THREE.TorusGeometry(PAD_VISUAL_RADIUS * 0.65, 0.008, 8, 16); // ring — area/aura
    case 'cannon': return new THREE.BoxGeometry(PAD_VISUAL_RADIUS * 1.3, PAD_VISUAL_RADIUS * 1.3, 0.02); // block — heavy
    default:       return new THREE.CylinderGeometry(PAD_VISUAL_RADIUS, PAD_VISUAL_RADIUS, 0.006, 24);   // EMPTY/LOCKED placeholder
  }
}

/** Build the merged trench geometry for the whole path (§3.6, §4.6: one draw call). */
function buildTrenchMesh(pathWaypoints) {
  const segmentGeoms = [];
  for (let i = 0; i < pathWaypoints.length - 1; i++) {
    const a = pathWaypoints[i], b = pathWaypoints[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const geo = new THREE.BoxGeometry(len, TRENCH_WIDTH, TRENCH_HEIGHT);
    geo.translate(len / 2, 0, TRENCH_HEIGHT / 2);
    geo.rotateZ(angle);
    geo.translate(a.x, a.y, 0);
    segmentGeoms.push(geo);
  }
  const merged = mergeGeometries(segmentGeoms, false);
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a3a4a, metalness: 0.2, roughness: 0.7 });
  const mesh = new THREE.Mesh(merged, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Build one pad: FOUR visual meshes (EMPTY/pulse/cryo/cannon silhouettes,
 * only one visible at a time — see setPadVisualState) + an invisible
 * oversized hit cylinder for raycasting (§3.8).
 */
function buildPad(padId, pos) {
  const group = new THREE.Group();
  group.position.set(pos.x, pos.y, 0);

  const byType = {};
  for (const key of ['empty', 'pulse', 'cryo', 'cannon']) {
    const geo = buildPadTypeGeometry(key === 'empty' ? null : key);
    // CylinderGeometry/ConeGeometry have Y as their axis; rotate +90° around X so
    // the flat empty pad disc lies on the XY board plane and cones point +Z.
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x4a6a8a, emissive: 0x14202c });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.z = key === 'empty' ? 0.003 : 0.01;
    mesh.visible = key === 'empty';
    group.add(mesh);
    byType[key] = mesh;
  }

  // §3.8: oversized, invisible, writes neither color nor depth, but DOES block raycasts.
  const hitGeo = new THREE.CylinderGeometry(PAD_HIT_RADIUS, PAD_HIT_RADIUS, 0.05, 16);
  hitGeo.rotateX(Math.PI / 2);
  const hitMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.userData.padId = padId;
  hitMesh.position.z = 0.025;
  group.add(hitMesh);

  return { group, byType, activeType: 'empty', hitMesh };
}

/** Build the Aegis Core: 3 shield rings + an octahedral crystal (§2.5). */
function buildCore(corePos) {
  const group = new THREE.Group();
  group.position.set(corePos.x, corePos.y, 0.01);

  const crystalGeo = new THREE.OctahedronGeometry(0.025, 0);
  const crystalMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 0.6 });
  const crystal = new THREE.Mesh(crystalGeo, crystalMat);
  crystal.position.z = 0.025;
  group.add(crystal);

  const ringColors = [0x10b981, 0x10b981, 0x10b981]; // all 3 rings start at the "healthy" color (§2.5)
  const rings = ringColors.map((color, i) => {
    const ringGeo = new THREE.TorusGeometry(0.032 + i * 0.008, 0.002, 8, 32);
    const ringMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.z = 0.015;
    group.add(ring);
    return ring;
  });

  return { group, crystal, rings };
}

/**
 * Build the whole static board for one level.
 * @param pathWaypoints  board-unit waypoints (from calibration.loadWaypoints())
 * @param padPositions   { [padId]: {x,y} } (from calibration.loadPads())
 * @param activePadIds   level.pads — only these pads get built/shown
 */
export function buildBoard(boardRoot, pathWaypoints, padPositions, activePadIds) {
  const trench = buildTrenchMesh(pathWaypoints);
  boardRoot.add(trench);

  const pads = {};
  const padHitMeshes = [];
  for (const padId of activePadIds) {
    const built = buildPad(padId, padPositions[padId]);
    boardRoot.add(built.group);
    pads[padId] = built;
    padHitMeshes.push(built.hitMesh);
  }

  const corePos = pathWaypoints[pathWaypoints.length - 1];
  const core = buildCore(corePos);
  boardRoot.add(core.group);

  function dispose() {
    trench.geometry.dispose();
    trench.material.dispose();
    for (const p of Object.values(pads)) {
      for (const m of Object.values(p.byType)) {
        m.geometry.dispose();
        m.material.dispose();
      }
      p.hitMesh.geometry.dispose();
      p.hitMesh.material.dispose();
    }
    core.crystal.geometry.dispose();
    core.crystal.material.dispose();
    for (const r of core.rings) {
      r.geometry.dispose();
      r.material.dispose();
    }
  }

  return { trench, pads, padHitMeshes, core, dispose };
}

/**
 * Apply a LOCKED / EMPTY / RECONFIGURING / typed visual state to one pad's marker.
 * Phase 4: swaps which pre-built silhouette mesh is visible (§8 redundant
 * encoding), not just the tint — dock.js's text label is the third channel.
 */
const TYPE_COLORS = { pulse: 0x38bdf8, cryo: 0x60e8ff, cannon: 0xf87171 };
const LOCKED_COLOR = 0x555555;
const EMPTY_COLOR = 0x4a6a8a;
const RECONFIG_COLOR = 0xf59e0b;

export function setPadVisualState(padVisual, { type, locked, reconfig = false }) {
  const nextType = locked ? 'empty' : (type || 'empty'); // a locked pad shows the neutral silhouette, dimmed
  if (nextType !== padVisual.activeType) {
    padVisual.byType[padVisual.activeType].visible = false;
    padVisual.byType[nextType].visible = true;
    padVisual.activeType = nextType;
  }
  const color = locked
    ? LOCKED_COLOR
    : (reconfig ? RECONFIG_COLOR : (type ? TYPE_COLORS[type] : EMPTY_COLOR));
  const emissive = locked ? 0x000000 : (reconfig ? 0x663c00 : color);
  const mesh = padVisual.byType[nextType];
  mesh.material.color.setHex(color);
  mesh.material.emissive.setHex(emissive);
}

/** Dim a ring and shift the crystal color as the core takes damage (§2.5). */
const CRYSTAL_COLORS_BY_HEARTS = { 3: 0x10b981, 2: 0xf59e0b, 1: 0xef4444, 0: 0xef4444 };

export function updateCoreVisual(core, heartsRemaining, dt = 0) {
  const clamped = Math.min(3, Math.max(0, heartsRemaining));
  const color = CRYSTAL_COLORS_BY_HEARTS[clamped];
  core.crystal.material.color.setHex(color);
  core.crystal.material.emissive.setHex(color);
  if (dt > 0) core.crystal.rotation.z += dt * 1.1;
  core.rings.forEach((ring, i) => {
    ring.visible = i < clamped; // a lost ring disappears, per §2.5 "removes one ring"
  });
}
