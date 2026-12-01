/**
 * AEGIS-AR board mesh construction — WebXR Tabletop Edition.
 *
 * Geometry remains expressed in normalized board units (width = 1.0) so
 * calibration.js and simulation.js coordinates map 1:1. main.js mounts
 * boardRoot inside xrAnchorGroup (scaled by 0.297 m and rotated -90° around X)
 * so every mesh lands flush on the printed 29.7 cm x 21.0 cm A4 sheet.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PAD_VISUAL_RADIUS = 0.03;
const PAD_HIT_RADIUS = 0.072;
const TRENCH_HEIGHT = 0.008;
const TRENCH_WIDTH = 0.012;

function buildPadTypeGeometry(type) {
  switch (type) {
    case 'pulse':  return new THREE.ConeGeometry(PAD_VISUAL_RADIUS * 0.8, 0.02, 8);
    case 'cryo':   return new THREE.TorusGeometry(PAD_VISUAL_RADIUS * 0.65, 0.008, 8, 16);
    case 'cannon': return new THREE.BoxGeometry(PAD_VISUAL_RADIUS * 1.3, PAD_VISUAL_RADIUS * 1.3, 0.02);
    default:       return new THREE.CylinderGeometry(PAD_VISUAL_RADIUS, PAD_VISUAL_RADIUS, 0.006, 24);
  }
}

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
  mesh.castShadow = true;
  return mesh;
}

function buildPad(padId, pos) {
  const group = new THREE.Group();
  group.position.set(pos.x, pos.y, 0);

  const byType = {};
  for (const key of ['empty', 'pulse', 'cryo', 'cannon']) {
    const geo = buildPadTypeGeometry(key === 'empty' ? null : key);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x4a6a8a, emissive: 0x14202c });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.z = key === 'empty' ? 0.003 : 0.01;
    mesh.visible = key === 'empty';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    byType[key] = mesh;
  }

  const hitGeo = new THREE.CylinderGeometry(PAD_HIT_RADIUS, PAD_HIT_RADIUS, 0.05, 16);
  hitGeo.rotateX(Math.PI / 2);
  const hitMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.userData.padId = padId;
  hitMesh.position.z = 0.025;
  group.add(hitMesh);

  return { group, byType, activeType: 'empty', hitMesh };
}

function buildCore(corePos) {
  const group = new THREE.Group();
  group.position.set(corePos.x, corePos.y, 0.01);

  const crystalGeo = new THREE.OctahedronGeometry(0.025, 0);
  const crystalMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 0.6 });
  const crystal = new THREE.Mesh(crystalGeo, crystalMat);
  crystal.position.z = 0.025;
  crystal.castShadow = true;
  group.add(crystal);

  const ringColors = [0x10b981, 0x10b981, 0x10b981];
  const rings = ringColors.map((color, i) => {
    const ringGeo = new THREE.TorusGeometry(0.032 + i * 0.008, 0.002, 8, 32);
    const ringMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.z = 0.015;
    ring.castShadow = true;
    group.add(ring);
    return ring;
  });

  return { group, crystal, rings };
}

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

const TYPE_COLORS = { pulse: 0x38bdf8, cryo: 0x60e8ff, cannon: 0xf87171 };
const LOCKED_COLOR = 0x555555;
const EMPTY_COLOR = 0x4a6a8a;
const RECONFIG_COLOR = 0xf59e0b;

export function setPadVisualState(padVisual, { type, locked, reconfig = false }) {
  const nextType = locked ? 'empty' : (type || 'empty');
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

const CRYSTAL_COLORS_BY_HEARTS = { 3: 0x10b981, 2: 0xf59e0b, 1: 0xef4444, 0: 0xef4444 };

export function updateCoreVisual(core, heartsRemaining, dt = 0) {
  const clamped = Math.min(3, Math.max(0, heartsRemaining));
  const color = CRYSTAL_COLORS_BY_HEARTS[clamped];
  core.crystal.material.color.setHex(color);
  core.crystal.material.emissive.setHex(color);
  if (dt > 0) core.crystal.rotation.z += dt * 1.1;
  core.rings.forEach((ring, i) => {
    ring.visible = i < clamped;
  });
}
