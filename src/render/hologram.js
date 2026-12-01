/**
 * AEGIS-AR status hologram (Blueprint v2.2 §3.6, §4.6).
 *
 * "Status hologram along the top margin (y = +0.345, 76° pitch). Keep its
 * canvas texture small (1024x256). Redraw the hologram canvas texture only
 * when displayed values change, not every frame." (§3.7)
 */
import * as THREE from 'three';
import { STRINGS as S } from '../ui/strings.js'; // §8 localization dictionary — hologram text goes through it too

const CANVAS_W = 1024;
const CANVAS_H = 256;

export function buildHologram(boardRoot) {
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');

  const texture = new THREE.CanvasTexture(canvas);
  // three@0.151.3 predates the r152 colorSpace rewrite (the same one that forced the
  // sRGBEncoding pin in vendor/VENDOR.md) — `Texture.colorSpace` doesn't exist yet at
  // this version; it's still `.encoding`. Confirmed by grepping the vendored
  // three.module.js directly rather than assuming the newer API carried over.
  texture.encoding = THREE.sRGBEncoding;

  const mat = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
  const geo = new THREE.PlaneGeometry(0.5, 0.125); // 1024:256 aspect, sized to sit along the top margin
  const mesh = new THREE.Mesh(geo, mat);
  // Positive +76° tilts the top away and the front normal toward the viewer (-Y, +Z);
  // z = 0.08 keeps the bottom edge (~0.019) above the board plane without clipping.
  mesh.position.set(0, 0.345, 0.08);
  mesh.rotation.x = THREE.MathUtils.degToRad(76); // §4.6: 76° pitch toward viewer
  boardRoot.add(mesh);

  let lastKey = null; // §3.7: redraw only when the displayed values actually change

  function render(ctx2d) {
    ctx2d.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx2d.fillStyle = 'rgba(10, 20, 30, 0.6)';
    ctx2d.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx2d.strokeStyle = '#38bdf8';
    ctx2d.lineWidth = 4;
    ctx2d.strokeRect(2, 2, CANVAS_W - 4, CANVAS_H - 4);
  }

  /** @param info { levelTitle, hearts, timeSec, phase } */
  function update(info) {
    const key = `${info.levelTitle}|${info.hearts}|${Math.floor(info.timeSec)}|${info.phase}`;
    if (key === lastKey) return; // §3.7: skip the redraw entirely when nothing displayed changed
    lastKey = key;

    render(ctx);
    ctx.fillStyle = '#e8f1fa';
    ctx.font = 'bold 48px monospace';
    ctx.fillText(info.levelTitle, 24, 70);
    ctx.font = '36px monospace';
    ctx.fillText(S.heartsLabel(info.hearts), 24, 140);
    ctx.fillText(S.timeLabel(Math.floor(info.timeSec)), 24, 200);
    ctx.font = 'bold 36px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(info.phase, CANVAS_W - 24, 140);
    ctx.textAlign = 'left';

    texture.needsUpdate = true; // only set when a real redraw happened
  }

  function dispose() {
    texture.dispose();
    mat.dispose();
    geo.dispose();
  }

  return { mesh, update, dispose };
}
