/**
 * AEGIS-AR lighting (Blueprint v2.2 §4.5, Tier-aware per §6).
 *
 * Phase 3 adds the HIGH/MED RoomEnvironment/PMREM path (render/environment.js)
 * and real blob-shadow quads for LOW tier (render/pools.js) — see NOTES.md
 * "Phase 3" for what changed from the Phase 1 placeholder.
 *
 * REAL CONSTRAINT, confirmed from mind-ar@1.2.5's own source (same method as
 * Phase 1's vendor research — read the actual file, don't assume): §6's
 * quality table lists AA as a per-tier toggle ("On" for HIGH/MED, "Off" for
 * LOW). MindARThree's constructor creates its renderer as
 * `new WebGLRenderer({ antialias: true, alpha: true })` with NO constructor
 * option to turn antialias off, and `renderer.antialias` is read-only after
 * construction (it's a WebGL context creation flag, not a runtime setting)
 * — there is no live way to toggle MSAA on this renderer post-construction.
 * So the AA column of §6's table is NOT implementable against MindARThree's
 * public API as shipped; antialiasing is always on, regardless of tier. The
 * LOW tier's actual savings come entirely from the pixel-ratio cap (already
 * in main.js) and skipping the environment map / shadow map — both of which
 * ARE implementable, and are the ones this file and environment.js control.
 */
import * as THREE from 'three';

export function buildLighting(boardRoot, tier = 'MED') {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x334455, 0.9);
  boardRoot.add(hemi);

  const key = new THREE.DirectionalLight(0xffffff, 1.1);
  key.position.set(0.3, 0.3, 0.6); // inside boardRoot, so it moves WITH the board (§3.5)
  boardRoot.add(key);

  if (tier === 'HIGH') {
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
  } else if (tier === 'MED') {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
  }
  // LOW tier: no shadow map at all (key.castShadow stays false) — render/pools.js's blob-shadow
  // quads (Phase 3) are the real LOW-tier substitute, not a placeholder.

  if (key.castShadow) {
    const shadowCam = key.shadow.camera;
    shadowCam.left = -0.6; shadowCam.right = 0.6;
    shadowCam.top = 0.5; shadowCam.bottom = -0.5;
    shadowCam.near = 0.05; shadowCam.far = 2;
  }

  return {
    hemi,
    key,
    dispose() {
      if (key.shadow?.map) key.shadow.map.dispose();
    },
  };
}

/**
 * §4.5: a soft low-opacity shadow catcher plane sized to the A4 landscape board.
 * Only meaningful when a real shadow map exists (HIGH/MED) — hidden at LOW tier
 * so it doesn't sit there doing nothing while blob shadows do the actual work.
 */
export function buildShadowCatcher(boardRoot, tier = 'MED') {
  const geo = new THREE.PlaneGeometry(1.0, 0.7071); // 297x210mm ratio
  const mat = new THREE.ShadowMaterial({ opacity: 0.38, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = -1; // §3.6: explicit renderOrder so HUD-adjacent planes composite correctly
  mesh.visible = tier !== 'LOW';
  boardRoot.add(mesh);
  return {
    mesh,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
