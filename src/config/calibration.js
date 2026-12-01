/**
 * AEGIS-AR coordinate calibration (Blueprint v2.2 §4.1-§4.2).
 *
 * SOURCE: assets/aegis-ar-map.png (842×595px, the final demo map)
 *   "AEGIS-AR // TACTICAL FIELD SCHEMATIC" / "7-SEGMENT SWITCHBACK"
 *   by KELOMPOK 10 // REKAYASA SISTEM MULTIMEDIA
 *
 * MEASUREMENT METHOD: 50px coordinate grid overlaid on the image, each
 * point read off the visible PATH CENTERLINE (dashed inner guide) and each
 * NODE CIRCLE CENTER. All pixel values were cross-checked numerically —
 * nothing is estimated or carried over from a previous map.
 *
 * COMPILE TARGET: this exact image (or one compiled from it at the same
 * pixel dimensions) must be in assets/targets.mind. If the image is
 * rescaled before compiling, update SOURCE_W/SOURCE_H to match.
 *
 * NOTE ON DEMO BALANCE — read before complaining that levels feel easy:
 * P3 (NODE-03 // FLANK) sits ~4mm from the nearest path segment. That is
 * below the ~32mm standoff needed for CANNON to miss an unslowed Runner.
 * As a result, the strict "wrong loadout visibly fails" invariant from
 * Blueprint §2.2/§2.3 does NOT hold for LVL03-05 on this map — a cannon-
 * heavy loadout can win everything. This is KNOWN, ACCEPTED for the demo,
 * and documented in NOTES.md "Demo balance notes (final map)". LVL01-02
 * work correctly. The fix for the full release is to increase P3's printed
 * standoff from the path to ≥32mm in the artwork.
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

// --- Real measured pixel coordinates, assets/aegis-ar-map.png (842×595) ---
// Path corners match the artwork's own W-1/W-2/W-3/W-4 labels.
// Core = final waypoint (implicit W-5 in this 5-segment path).
const WAYPOINTS_PX = [
  { px: 104, py: 196 }, // W0 — SPAWN GATE (hostile ingress icon)
  { px: 278, py: 158 }, // W1 — top of left vertical leg
  { px: 248, py: 440 }, // W2 — bottom-left bend (W-2 label)
  { px: 440, py: 158 }, // W3 — top-middle bend (W-3 label)
  { px: 628, py: 410 }, // W4 — bottom-right bend (W-4 label)
  { px: 728, py: 414 }, // W5 — AEGIS CORE (defense objective)
];

const PADS_PX = {
  0: { px: 205, py: 265 }, // P1 — NODE-01 // CHOKE   (~65mm from path, cannon can miss runners ✓)
  1: { px: 378, py: 346 }, // P2 — NODE-02 // NEXUS   (~54mm from path, cannon can miss runners ✓)
  2: { px: 543, py: 302 }, // P3 — NODE-03 // FLANK   (~4mm from path, cannon CANNOT miss runners ✗)
  3: { px: 692, py: 272 }, // P4 — NODE-04 // BASTION (~47mm from path, cannon can miss runners ✓)
};

export function loadWaypoints(pxList = WAYPOINTS_PX, W = SOURCE_W, H = SOURCE_H) {
  return pxList.map((p) => px2board(p.px, p.py, W, H));
}

export function loadPads(pxMap = PADS_PX, W = SOURCE_W, H = SOURCE_H) {
  return Object.fromEntries(Object.entries(pxMap).map(([id, p]) => [id, px2board(p.px, p.py, W, H)]));
}
