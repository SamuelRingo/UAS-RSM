/**
 * AEGIS-AR coordinate calibration (Blueprint v2.2 §4.1-§4.2).
 *
 * SOURCE: assets/aegis-ar-map.png (842×595px, the final demo map)
 *   "AEGIS-AR // TACTICAL FIELD MAP"
 *   by KELOMPOK 10 // REKAYASA SISTEM MULTIMEDIA
 *
 * MEASUREMENT METHOD: Pixel-measured directly off assets/aegis-ar-map.png
 * along the 7-segment orthogonal dashed centerline (W0 spawn through W7 core)
 * and the four octagonal pad centers (P1–P4). All four pads sit at ~25–30mm
 * (~0.084–0.100 board units) standoff from their adjacent track segments.
 *
 * COMPILE TARGET: this exact image (or one compiled from it at the same
 * pixel dimensions) must be in assets/targets.mind. If the image is
 * rescaled before compiling, update SOURCE_W/SOURCE_H to match.
 */

const SOURCE_W = 842; // px — assets/aegis-ar-map.png actual dimensions
const SOURCE_H = 595;

/** Exact formula from §4.1. px,py are pixel coords in the compiled image. */
export function px2board(px, py, W = SOURCE_W, H = SOURCE_H) {
  return {
    x: px / W - 0.5,
    y: (H / 2 - py) / W,
  };
}

// --- Measured pixel coordinates, assets/aegis-ar-map.png (842×595) ---
// 7-segment orthogonal switchback matching the dashed path centerline and W-1..W-4 bends.
const WAYPOINTS_PX = [
  { px: 119, py: 193 }, // W0 — SPAWN GATE
  { px: 281, py: 193 }, // W1 — W-1 top-left turn
  { px: 281, py: 429 }, // W2 — W-2 bottom-left turn
  { px: 465, py: 429 }, // W3 — bottom-middle turn
  { px: 465, py: 202 }, // W4 — W-3 top-middle turn
  { px: 619, py: 202 }, // W5 — top-right turn
  { px: 619, py: 391 }, // W6 — W-4 bottom-right turn
  { px: 726, py: 391 }, // W7 — AEGIS CORE
];

const PADS_PX = {
  0: { px: 206, py: 266 }, // P1 — NODE-01 // CHOKE   (~0.087 board units / 25.7mm standoff)
  1: { px: 373, py: 348 }, // P2 — NODE-02 // NEXUS   (~0.096 board units / 28.6mm standoff)
  2: { px: 544, py: 282 }, // P3 — NODE-03 // FLANK   (~0.089 board units / 26.5mm standoff)
  3: { px: 695, py: 269 }, // P4 — NODE-04 // BASTION (~0.090 board units / 26.8mm standoff)
};

export function loadWaypoints(pxList = WAYPOINTS_PX, W = SOURCE_W, H = SOURCE_H) {
  return pxList.map((p) => px2board(p.px, p.py, W, H));
}

export function loadPads(pxMap = PADS_PX, W = SOURCE_W, H = SOURCE_H) {
  return Object.fromEntries(Object.entries(pxMap).map(([id, p]) => [id, px2board(p.px, p.py, W, H)]));
}
