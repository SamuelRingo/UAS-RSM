/**
 * AEGIS-AR environment lighting — RoomEnvironment + PMREM (Blueprint v2.2 §4.5, §6).
 *
 * "RoomEnvironment via PMREMGenerator gives metal parts reflections. Keep
 * environment intensity moderate so the models do not look dark against the
 * paper." Per the §6 quality-tier table, only HIGH and MED get an environment
 * map; LOW uses hemisphere+directional only (already built in lighting.js —
 * nothing extra to add for LOW, which is why this module is a no-op there).
 *
 * KNOWN GPU/CPU COST (why this is tier-gated at all): PMREMGenerator renders
 * the RoomEnvironment scene to a cubemap and convolves it — a one-time cost
 * at level-load, not per-frame, but non-trivial on a mid-range phone's GPU.
 * Call `buildEnvironment` once per level load, never per frame, and dispose
 * the previous environment texture before building a new one (leaking PMREM
 * render targets across level transitions would defeat §3.7's "dispose
 * textures on teardown" rule).
 */
import { PMREMGenerator } from 'three'; // exported from three CORE, not an addon — confirmed in vendor/VENDOR.md's export-list check
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

let cachedPMREMTexture = null;
let cachedPMREMGenerator = null;

/**
 * @param renderer  the MindARThree renderer (its antialias setting is NOT
 *                  configurable here — see the AA note in lighting.js)
 * @param scene     the scene to attach scene.environment to
 * @param tier      'HIGH' | 'MED' | 'LOW' — LOW is a deliberate no-op (§6 table)
 */
export function buildEnvironment(renderer, scene, tier) {
  if (tier === 'LOW') {
    scene.environment = null; // §6: LOW tier gets no environment map, hemi+directional only
    return;
  }
  if (!cachedPMREMGenerator) cachedPMREMGenerator = new PMREMGenerator(renderer);
  if (cachedPMREMTexture) cachedPMREMTexture.dispose(); // §3.7: dispose before replacing

  const env = new RoomEnvironment();
  cachedPMREMTexture = cachedPMREMGenerator.fromScene(env, 0.04).texture;
  scene.environment = cachedPMREMTexture;
  env.dispose(); // RoomEnvironment's own dispose() frees its box meshes/materials, not the PMREM output
}

export function disposeEnvironment(scene) {
  if (cachedPMREMTexture) { cachedPMREMTexture.dispose(); cachedPMREMTexture = null; }
  if (cachedPMREMGenerator) { cachedPMREMGenerator.dispose(); cachedPMREMGenerator = null; }
  scene.environment = null;
}
