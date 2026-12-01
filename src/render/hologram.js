/**
 * AEGIS-AR status hologram (Priority 3: raised & enlarged tactical HUD panel).
 * Redraws its 1024x256 canvas texture only when displayed values change (§3.7).
 */
import * as THREE from 'three';
import { STRINGS as S } from '../ui/strings.js';

const CANVAS_W = 1024;
const CANVAS_H = 256;

export function buildHologram(boardRoot) {
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');

  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;

  const group = new THREE.Group();
  // Raised higher off the desk (+Z = 0.165) and pushed slightly behind top border (+Y = 0.365)
  // so it never clips turrets or enemies while remaining legible from a seated angle.
  group.position.set(0, 0.365, 0.165);
  group.rotation.x = THREE.MathUtils.degToRad(68);
  boardRoot.add(group);

  // Enlarged 1.44x (0.72 x 0.18 board units)
  const geo = new THREE.PlaneGeometry(0.72, 0.18);
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  group.add(mesh);

  // Subtle holographic projector emitter bar beneath the floating panel
  const baseGeo = new THREE.BoxGeometry(0.46, 0.008, 0.006);
  const baseMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.55,
  });
  const baseBar = new THREE.Mesh(baseGeo, baseMat);
  baseBar.position.set(0, -0.105, -0.004);
  group.add(baseBar);

  let lastKey = null;

  function renderFrame(ctx2d, hearts) {
    ctx2d.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Translucent dark slate backing with subtle scanlines
    ctx2d.fillStyle = 'rgba(8, 16, 26, 0.78)';
    ctx2d.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx2d.fillStyle = 'rgba(56, 189, 248, 0.05)';
    for (let y = 8; y < CANVAS_H; y += 12) {
      ctx2d.fillRect(4, y, CANVAS_W - 8, 2);
    }

    // Outer frame + corner accent brackets
    const accent = hearts <= 1 ? '#f87171' : '#38bdf8';
    ctx2d.strokeStyle = accent;
    ctx2d.lineWidth = 4;
    ctx2d.strokeRect(4, 4, CANVAS_W - 8, CANVAS_H - 8);

    ctx2d.fillStyle = accent;
    const b = 26;
    ctx2d.fillRect(2, 2, b, 8);
    ctx2d.fillRect(2, 2, 8, b);
    ctx2d.fillRect(CANVAS_W - 2 - b, 2, b, 8);
    ctx2d.fillRect(CANVAS_W - 10, 2, 8, b);
    ctx2d.fillRect(2, CANVAS_H - 10, b, 8);
    ctx2d.fillRect(2, CANVAS_H - 2 - b, 8, b);
    ctx2d.fillRect(CANVAS_W - 2 - b, CANVAS_H - 10, b, 8);
    ctx2d.fillRect(CANVAS_W - 10, CANVAS_H - 2 - b, 8, b);
  }

  /** @param info { levelTitle, hearts, timeSec, phase, remainingEnemies?, totalEnemies? } */
  function update(info) {
    const rem = info.remainingEnemies ?? '';
    const tot = info.totalEnemies ?? '';
    const key = `${info.levelTitle}|${info.hearts}|${Math.floor(info.timeSec)}|${info.phase}|${rem}/${tot}`;
    if (key === lastKey) return;
    lastKey = key;

    renderFrame(ctx, info.hearts);

    // Top row: Sector title + Phase badge
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 52px monospace';
    ctx.fillText(info.levelTitle, 32, 74);

    ctx.fillStyle = info.phase === 'PLAYING' ? '#10b981' : '#38bdf8';
    ctx.font = 'bold 40px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`// ${info.phase}`, CANVAS_W - 32, 72);
    ctx.textAlign = 'left';

    // Bottom row: Hearts, Timer, and Enemy Counter
    ctx.fillStyle = info.hearts <= 1 ? '#f87171' : '#e8f1fa';
    ctx.font = 'bold 42px monospace';
    ctx.fillText(S.heartsLabel(info.hearts), 32, 154);

    ctx.fillStyle = '#9fd8ff';
    ctx.font = '38px monospace';
    ctx.fillText(S.timeLabel(Math.floor(info.timeSec)), 32, 214);

    if (rem !== '' && tot !== '') {
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 40px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`HOSTILES ${rem}/${tot}`, CANVAS_W - 32, 184);
      ctx.textAlign = 'left';
    }

    texture.needsUpdate = true;
  }

  function dispose() {
    texture.dispose();
    mat.dispose();
    geo.dispose();
    baseGeo.dispose();
    baseMat.dispose();
  }

  return { mesh: group, update, dispose };
}
