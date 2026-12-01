/**
 * AEGIS-AR 3D board meshes (Priority 3: Spawn Gate, animated path chevrons,
 * 2-piece composite turrets with recoil/spin, and dual-ring AEGIS Core).
 *
 * Board coordinate system (in boardRoot local space):
 *   x in [-0.5, +0.5], y in [-0.353, +0.353], +z points straight up off the desk.
 */
import * as THREE from 'three';

const PAD_RADIUS = 0.045;
const PAD_HEIGHT = 0.008;
const PATH_WIDTH = 0.032;

const TURRET_ACCENTS = {
  pulse:  0x38bdf8,
  cryo:   0x60e8ff,
  cannon: 0xf87171,
};

/**
 * Builds the 3D Spawn Gate portal at W0, oriented along the first path segment.
 */
function buildSpawnGate(boardRoot, w0, w1, disposables) {
  const gateGroup = new THREE.Group();
  gateGroup.position.set(w0.x, w0.y, 0);
  const angle = Math.atan2(w1.y - w0.y, w1.x - w0.x);
  gateGroup.rotation.z = angle;
  boardRoot.add(gateGroup);

  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.65,
    roughness: 0.35,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.95,
  });
  const portalMat = new THREE.MeshBasicMaterial({
    color: 0xf87171,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const pillarGeo = new THREE.BoxGeometry(0.012, 0.012, 0.056);
  const lintelGeo = new THREE.BoxGeometry(0.014, 0.068, 0.012);
  const ringGeo = new THREE.TorusGeometry(0.02, 0.0025, 10, 24);
  ringGeo.rotateY(Math.PI / 2);
  const portalGeo = new THREE.CircleGeometry(0.019, 20);
  portalGeo.rotateY(Math.PI / 2);

  disposables.push(pillarMat, hazardMat, portalMat, pillarGeo, lintelGeo, ringGeo, portalGeo);

  const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
  leftPillar.position.set(0, 0.027, 0.028);
  const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
  rightPillar.position.set(0, -0.027, 0.028);
  const lintel = new THREE.Mesh(lintelGeo, pillarMat);
  lintel.position.set(0, 0, 0.058);

  const portalRing = new THREE.Mesh(ringGeo, hazardMat);
  portalRing.position.set(0.002, 0, 0.028);

  const portalCore = new THREE.Mesh(portalGeo, portalMat);
  portalCore.position.set(0.002, 0, 0.028);

  gateGroup.add(leftPillar, rightPillar, lintel, portalRing, portalCore);
  return { group: gateGroup, ring: portalRing, coreMat: portalMat };
}

/**
 * Builds the enemy path trench, glowing side rails, and animated flow chevrons
 * so the lane direction from SPAWN GATE -> AEGIS CORE reads clearly on camera.
 */
function buildPathMesh(boardRoot, waypoints, disposables) {
  const pathGroup = new THREE.Group();
  boardRoot.add(pathGroup);

  const trenchMat = new THREE.MeshStandardMaterial({
    color: 0x16202c,
    roughness: 0.85,
    metalness: 0.2,
  });
  const railMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.45,
  });
  const chevronGeo = new THREE.ConeGeometry(0.007, 0.014, 3);
  chevronGeo.rotateZ(-Math.PI / 2); // point +X along segment direction
  const chevronMat = new THREE.MeshBasicMaterial({
    color: 0xf87171,
    transparent: true,
    opacity: 0.85,
  });
  disposables.push(trenchMat, railMat, chevronGeo, chevronMat);

  const segments = [];
  let totalLen = 0;

  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) continue;

    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const angle = Math.atan2(dy, dx);

    const segGeo = new THREE.BoxGeometry(len + PATH_WIDTH * 0.6, PATH_WIDTH, 0.0025);
    disposables.push(segGeo);
    const seg = new THREE.Mesh(segGeo, trenchMat);
    seg.position.set(midX, midY, 0.0012);
    seg.rotation.z = angle;
    seg.receiveShadow = true;
    pathGroup.add(seg);

    // Subtle edge guide rails
    const railGeo = new THREE.BoxGeometry(len, 0.0018, 0.003);
    disposables.push(railGeo);
    const nx = -dy / len;
    const ny = dx / len;
    const offset = PATH_WIDTH * 0.52;

    const railL = new THREE.Mesh(railGeo, railMat);
    railL.position.set(midX + nx * offset, midY + ny * offset, 0.0018);
    railL.rotation.z = angle;
    const railR = new THREE.Mesh(railGeo, railMat);
    railR.position.set(midX - nx * offset, midY - ny * offset, 0.0018);
    railR.rotation.z = angle;
    pathGroup.add(railL, railR);

    segments.push({ a, b, len, angle, startDist: totalLen });
    totalLen += len;
  }

  // Animated flow chevrons marching continuously from W0 to core
  const chevrons = [];
  const chevronCount = Math.max(8, Math.floor(totalLen / 0.095));
  for (let i = 0; i < chevronCount; i++) {
    const mesh = new THREE.Mesh(chevronGeo, chevronMat);
    mesh.position.z = 0.0036;
    pathGroup.add(mesh);
    chevrons.push({ mesh, phase: i / chevronCount });
  }

  return { group: pathGroup, segments, totalLen, chevrons };
}

/**
 * Builds an upgraded 2-piece composite turret visual for a pad:
 *  - Armored dark-steel base collar + glowing accent ring
 *  - Distinct articulated top head (spire, cryo emitter, or twin-barrel cannon)
 */
function buildCompositeTurrets(padGroup, disposables) {
  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.7,
    roughness: 0.3,
  });
  const pulseMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.65,
    metalness: 0.3,
    roughness: 0.3,
  });
  const cryoMat = new THREE.MeshStandardMaterial({
    color: 0x60e8ff,
    emissive: 0x0891b2,
    emissiveIntensity: 0.7,
    metalness: 0.25,
    roughness: 0.25,
  });
  const cannonMat = new THREE.MeshStandardMaterial({
    color: 0xf87171,
    emissive: 0xb91c1c,
    emissiveIntensity: 0.55,
    metalness: 0.5,
    roughness: 0.35,
  });

  const collarGeo = new THREE.CylinderGeometry(0.022, 0.028, 0.014, 12);
  collarGeo.rotateX(Math.PI / 2);

  // PULSE: tall prism spire + floating focus halo
  const pulseSpireGeo = new THREE.ConeGeometry(0.015, 0.042, 6);
  pulseSpireGeo.rotateX(Math.PI / 2);
  const pulseHaloGeo = new THREE.TorusGeometry(0.016, 0.0022, 8, 20);

  // CRYO: central core column + tilted cryogenic emitter ring
  const cryoCoreGeo = new THREE.CylinderGeometry(0.01, 0.013, 0.032, 8);
  cryoCoreGeo.rotateX(Math.PI / 2);
  const cryoRingGeo = new THREE.TorusGeometry(0.02, 0.004, 10, 20);

  // CANNON: heavy armored turret block + twin forward barrels
  const cannonHeadGeo = new THREE.BoxGeometry(0.028, 0.026, 0.022);
  const barrelGeo = new THREE.CylinderGeometry(0.0035, 0.004, 0.026, 8);
  barrelGeo.rotateZ(Math.PI / 2);

  disposables.push(
    armorMat, pulseMat, cryoMat, cannonMat,
    collarGeo, pulseSpireGeo, pulseHaloGeo,
    cryoCoreGeo, cryoRingGeo, cannonHeadGeo, barrelGeo
  );

  // --- PULSE assembly ---
  const pulseGroup = new THREE.Group();
  const pCollar = new THREE.Mesh(collarGeo, armorMat);
  pCollar.position.z = PAD_HEIGHT + 0.007;
  const pSpire = new THREE.Mesh(pulseSpireGeo, pulseMat);
  pSpire.position.z = PAD_HEIGHT + 0.028;
  const pHalo = new THREE.Mesh(pulseHaloGeo, pulseMat);
  pHalo.position.z = PAD_HEIGHT + 0.034;
  pulseGroup.add(pCollar, pSpire, pHalo);
  pulseGroup.visible = false;
  padGroup.add(pulseGroup);

  // --- CRYO assembly ---
  const cryoGroup = new THREE.Group();
  const cCollar = new THREE.Mesh(collarGeo, armorMat);
  cCollar.position.z = PAD_HEIGHT + 0.007;
  const cCore = new THREE.Mesh(cryoCoreGeo, cryoMat);
  cCore.position.z = PAD_HEIGHT + 0.022;
  const cRing = new THREE.Mesh(cryoRingGeo, cryoMat);
  cRing.position.z = PAD_HEIGHT + 0.026;
  cryoGroup.add(cCollar, cCore, cRing);
  cryoGroup.visible = false;
  padGroup.add(cryoGroup);

  // --- CANNON assembly ---
  const cannonGroup = new THREE.Group();
  const kCollar = new THREE.Mesh(collarGeo, armorMat);
  kCollar.position.z = PAD_HEIGHT + 0.007;
  const kHead = new THREE.Group();
  kHead.position.z = PAD_HEIGHT + 0.022;
  const kBlock = new THREE.Mesh(cannonHeadGeo, cannonMat);
  const kBarrelL = new THREE.Mesh(barrelGeo, armorMat);
  kBarrelL.position.set(0.018, 0.006, 0.002);
  const kBarrelR = new THREE.Mesh(barrelGeo, armorMat);
  kBarrelR.position.set(0.018, -0.006, 0.002);
  kHead.add(kBlock, kBarrelL, kBarrelR);
  cannonGroup.add(kCollar, kHead);
  cannonGroup.visible = false;
  padGroup.add(cannonGroup);

  return {
    meshes: { pulse: pulseGroup, cryo: cryoGroup, cannon: cannonGroup },
    parts: { pHalo, cRing, kHead },
  };
}

/**
 * Builds the 3D board meshes onto boardRoot:
 *  - Spawn Gate at waypoints[0]
 *  - Path trench + animated directional chevrons
 *  - Deployable turret pads (with 2-piece composite turret silhouettes)
 *  - AEGIS Core crystal + dual counter-rotating shield rings at waypoints[last]
 */
export function buildBoard(boardRoot, waypoints, padPositions, activePadIds) {
  const disposables = [];
  const activeSet = new Set(activePadIds);

  // 1. Spawn Gate at W0
  const spawnGate = waypoints.length >= 2
    ? buildSpawnGate(boardRoot, waypoints[0], waypoints[1], disposables)
    : null;

  // 2. Enemy path + animated chevrons
  const pathVisual = buildPathMesh(boardRoot, waypoints, disposables);

  // 3. Turret pads
  const pads = {};
  const padHitMeshes = [];
  const padGeo = new THREE.CylinderGeometry(PAD_RADIUS, PAD_RADIUS * 1.08, PAD_HEIGHT, 8);
  padGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.RingGeometry(PAD_RADIUS * 0.88, PAD_RADIUS * 1.06, 8);
  const hitGeo = new THREE.CylinderGeometry(PAD_RADIUS * 1.35, PAD_RADIUS * 1.35, 0.06, 12);
  hitGeo.rotateX(Math.PI / 2);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  disposables.push(padGeo, rimGeo, hitGeo, hitMat);

  for (const pad of padPositions) {
    const padGroup = new THREE.Group();
    padGroup.position.set(pad.x, pad.y, 0);
    boardRoot.add(padGroup);

    const isActive = activeSet.has(pad.id);
    const baseMat = new THREE.MeshStandardMaterial({
      color: isActive ? 0x1e293b : 0x0f172a,
      metalness: 0.45,
      roughness: 0.55,
      transparent: !isActive,
      opacity: isActive ? 1.0 : 0.35,
    });
    const rimMat = new THREE.MeshBasicMaterial({
      color: isActive ? 0x38bdf8 : 0x475569,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isActive ? 0.85 : 0.25,
    });
    disposables.push(baseMat, rimMat);

    const baseMesh = new THREE.Mesh(padGeo, baseMat);
    baseMesh.position.z = PAD_HEIGHT / 2;
    baseMesh.receiveShadow = true;
    padGroup.add(baseMesh);

    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.position.z = PAD_HEIGHT + 0.001;
    padGroup.add(rimMesh);

    const composite = buildCompositeTurrets(padGroup, disposables);

    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.position.z = 0.03;
    hitMesh.userData.padId = pad.id;
    padGroup.add(hitMesh);
    padHitMeshes.push(hitMesh);

    pads[pad.id] = {
      group: padGroup,
      baseMat,
      rimMat,
      turretMeshes: composite.meshes,
      parts: composite.parts,
      activeType: null,
      recoil: 0,
    };
  }

  // 4. AEGIS Core at final waypoint
  const corePos = waypoints[waypoints.length - 1];
  const coreGroup = new THREE.Group();
  coreGroup.position.set(corePos.x, corePos.y, 0.044);
  boardRoot.add(coreGroup);

  const coreBaseGeo = new THREE.CylinderGeometry(0.032, 0.042, 0.012, 8);
  coreBaseGeo.rotateX(Math.PI / 2);
  const coreBaseMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.7,
    roughness: 0.3,
  });
  const coreBase = new THREE.Mesh(coreBaseGeo, coreBaseMat);
  coreBase.position.z = -0.038;
  coreGroup.add(coreBase);

  const coreGeo = new THREE.OctahedronGeometry(0.028, 0);
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x059669,
    emissiveIntensity: 0.75,
    metalness: 0.2,
    roughness: 0.25,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreGroup.add(coreMesh);

  const ringOuterGeo = new THREE.TorusGeometry(0.042, 0.0026, 8, 28);
  const ringInnerGeo = new THREE.TorusGeometry(0.033, 0.002, 8, 24);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const ringOuter = new THREE.Mesh(ringOuterGeo, ringMat);
  const ringInner = new THREE.Mesh(ringInnerGeo, ringMat);
  ringInner.rotation.x = Math.PI / 3;
  coreGroup.add(ringOuter, ringInner);
  disposables.push(coreBaseGeo, coreBaseMat, coreGeo, coreMat, ringOuterGeo, ringInnerGeo, ringMat);

  return {
    pads,
    padHitMeshes,
    core: { group: coreGroup, mesh: coreMesh, mat: coreMat, ringOuter, ringInner, ringMat },
    spawnGate,
    pathVisual,
    dispose() {
      for (const d of disposables) {
        if (d && typeof d.dispose === 'function') d.dispose();
      }
    },
  };
}

/** Triggers a visual recoil kick when a turret fires (called from main.js). */
export function triggerPadFireAnim(padVisual) {
  if (!padVisual) return;
  padVisual.recoil = 1.0;
}

/** Updates a pad's visible turret silhouette, accent rim, and idle/recoil motion. */
export function setPadVisualState(padVisual, { type, locked, reconfig }, dt = 0) {
  if (!padVisual) return;
  padVisual.activeType = type || null;

  for (const [k, mesh] of Object.entries(padVisual.turretMeshes)) {
    mesh.visible = k === type;
  }

  if (locked) {
    padVisual.rimMat.color.setHex(0x475569);
    padVisual.rimMat.opacity = 0.25;
  } else if (reconfig) {
    padVisual.rimMat.color.setHex(0xfacc15);
    padVisual.rimMat.opacity = 0.95;
  } else if (type && TURRET_ACCENTS[type]) {
    padVisual.rimMat.color.setHex(TURRET_ACCENTS[type]);
    padVisual.rimMat.opacity = 0.95;
  } else {
    padVisual.rimMat.color.setHex(0x38bdf8);
    padVisual.rimMat.opacity = 0.75;
  }

  // Subtle idle animations & firing recoil decay
  if (padVisual.recoil > 0) {
    padVisual.recoil = Math.max(0, padVisual.recoil - dt * 6.5);
  }
  if (padVisual.parts) {
    if (type === 'pulse') {
      padVisual.parts.pHalo.rotation.z += dt * 2.4;
      padVisual.parts.pHalo.position.z = PAD_HEIGHT + 0.034 + padVisual.recoil * 0.008;
    } else if (type === 'cryo') {
      padVisual.parts.cRing.rotation.z -= dt * 1.8;
      padVisual.parts.cRing.rotation.x = 0.25 * Math.sin(performance.now() * 0.003);
    } else if (type === 'cannon') {
      padVisual.parts.kHead.position.x = -padVisual.recoil * 0.007;
    }
  }
}

/** Animates the AEGIS Core crystal, Spawn Gate pulse, and path flow chevrons each render frame. */
export function updateCoreVisual(core, hearts, dt, board = null) {
  if (!core) return;
  core.mesh.rotation.z += dt * 1.3;
  core.ringOuter.rotation.z -= dt * 0.9;
  core.ringInner.rotation.y += dt * 1.4;

  const isLow = hearts <= 1;
  const hex = isLow ? 0xef4444 : (hearts === 2 ? 0xf59e0b : 0x10b981);
  core.mat.color.setHex(hex);
  core.mat.emissive.setHex(hex);
  core.ringMat.color.setHex(isLow ? 0xf87171 : 0x38bdf8);

  if (!board) return;

  // Pulse the Spawn Gate ring
  if (board.spawnGate) {
    const pulse = 0.92 + 0.1 * Math.sin(performance.now() * 0.006);
    board.spawnGate.ring.scale.setScalar(pulse);
    board.spawnGate.coreMat.opacity = 0.24 + 0.14 * Math.sin(performance.now() * 0.006);
  }

  // March chevrons along the path segments toward the AEGIS Core
  const pv = board.pathVisual;
  if (pv && pv.totalLen > 0) {
    const speedNorm = 0.14 / pv.totalLen; // ~14 cm/sec flow speed
    for (const c of pv.chevrons) {
      c.phase = (c.phase + dt * speedNorm) % 1;
      const targetDist = c.phase * pv.totalLen;
      for (let i = 0; i < pv.segments.length; i++) {
        const seg = pv.segments[i];
        if (targetDist <= seg.startDist + seg.len || i === pv.segments.length - 1) {
          const localT = seg.len > 0 ? Math.min(1, Math.max(0, (targetDist - seg.startDist) / seg.len)) : 0;
          c.mesh.position.x = seg.a.x + (seg.b.x - seg.a.x) * localT;
          c.mesh.position.y = seg.a.y + (seg.b.y - seg.a.y) * localT;
          c.mesh.rotation.z = seg.angle;
          break;
        }
      }
    }
  }
}
