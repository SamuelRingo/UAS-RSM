/**
 * AEGIS-AR input handling (Blueprint v2.2 §3.8).
 *
 * D9: the bottom dock (ui/dock.js) is the PRIMARY input path. This module is
 * the SECONDARY 3D tap-select path — raycasting against oversized invisible
 * pad hit-cylinders in the board, for players who prefer tapping the pad
 * directly on screen. Both paths must call the same onPadTap(padId) callback
 * so dock.js and this module never diverge in behavior.
 *
 * Per §3.8:
 *  - pointer events, converted to NDC via canvas.getBoundingClientRect()
 *  - ignore taps that move more than ~10px (avoids accidental fires while panning)
 *  - raycast only against a dedicated layer of oversized (r=0.072, ~21mm) invisible
 *    pad hit cylinders with colorWrite:false, depthWrite:false (see render/boardMesh.js)
 *  - touch-action: manipulation is set in styles/hud.css to kill double-tap zoom
 */
import * as THREE from 'three';

const TAP_MOVE_THRESHOLD_PX = 10;

export function attachPadTapInput({ renderer, camera, padHitMeshes, onPadTap }) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const canvas = renderer.domElement;

  let downX = 0, downY = 0, moved = false;

  function toNDC(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  function isVisibleInScene(obj) {
    let cur = obj;
    while (cur) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return true;
  }

  function onPointerDown(ev) {
    downX = ev.clientX; downY = ev.clientY; moved = false;
  }
  function onPointerMove(ev) {
    if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > TAP_MOVE_THRESHOLD_PX) moved = true;
  }
  function onPointerUp(ev) {
    if (moved) return; // this was a pan/drag, not a tap — ignore (§3.8)
    if (!padHitMeshes.length) return;
    toNDC(ev.clientX, ev.clientY);
    // Ensure anchor matrixWorld is current before raycasting against hit cylinders.
    padHitMeshes[0].parent?.parent?.updateMatrixWorld(true);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(padHitMeshes, false);
    if (hits.length > 0 && isVisibleInScene(hits[0].object)) {
      const padId = hits[0].object.userData.padId;
      onPadTap(padId);
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown, { passive: true });
  canvas.addEventListener('pointermove', onPointerMove, { passive: true });
  canvas.addEventListener('pointerup', onPointerUp, { passive: true });

  return {
    detach() {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
    },
  };
}
