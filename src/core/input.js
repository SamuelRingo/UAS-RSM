/**
 * AEGIS-AR input handling — WebXR DOM Overlay & 3D Pad Tap Raycasting.
 *
 * Uses window pointer events (since WebXR dom-overlay receives touch input
 * across the screen) and raycasts via renderer.xr.getCamera() when an XR
 * session is active.
 */
import * as THREE from 'three';

const TAP_MOVE_THRESHOLD_PX = 10;

export function attachPadTapInput({ renderer, camera, padHitMeshes, isEnabled, onPadTap }) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  let downX = 0, downY = 0, moved = false;

  function toNDC(clientX, clientY) {
    ndc.x = (clientX / window.innerWidth) * 2 - 1;
    ndc.y = -(clientY / window.innerHeight) * 2 + 1;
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
    if (ev.target && ev.target.closest('button, #dock')) return;
    downX = ev.clientX;
    downY = ev.clientY;
    moved = false;
  }

  function onPointerMove(ev) {
    if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > TAP_MOVE_THRESHOLD_PX) {
      moved = true;
    }
  }

  function onPointerUp(ev) {
    if (moved) return;
    if (ev.target && ev.target.closest('button, #dock')) return;
    if (isEnabled && !isEnabled()) return;
    if (!padHitMeshes.length) return;

    toNDC(ev.clientX, ev.clientY);
    padHitMeshes[0].parent?.parent?.parent?.updateMatrixWorld(true);

    const activeCam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    raycaster.setFromCamera(ndc, activeCam);

    const hits = raycaster.intersectObjects(padHitMeshes, false);
    if (hits.length > 0 && isVisibleInScene(hits[0].object)) {
      const padId = hits[0].object.userData.padId;
      onPadTap(padId);
    }
  }

  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp, { passive: true });

  return {
    detach() {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    },
  };
}
