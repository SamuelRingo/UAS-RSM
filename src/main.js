/**
 * AEGIS-AR bootstrap (Blueprint v2.2 §3, §5.3, §3.11).
 *
 * Orchestrates: MindARThree init (with URL-param filter overrides, since
 * §5.4's filter values are fixed at construction — see vendor/VENDOR.md),
 * the state machine (core/state.js), the fixed-step loop (core/loop.js), the
 * pure simulation (game/simulation.js, UNCHANGED from what tools/balance.mjs
 * runs headlessly), and the render/UI layers.
 */
import * as THREE from 'three';
import { MindARThree } from 'mindar-image-three';

import { createSim, buildPath } from './game/simulation.js';
import { TURRETS, ENEMIES } from './config/tuning.js';
import { loadWaypoints, loadPads } from './config/calibration.js';
import { LEVELS } from './config/levels.js';

import { createStateMachine, States } from './core/state.js';
import { createLoop } from './core/loop.js';
import { attachPadTapInput } from './core/input.js';

import { buildBoard, setPadVisualState, updateCoreVisual } from './render/boardMesh.js';
import { createPools } from './render/pools.js';
import { buildLighting, buildShadowCatcher } from './render/lighting.js';
import { buildEnvironment, disposeEnvironment } from './render/environment.js';
import { buildHologram } from './render/hologram.js';

import { buildDock } from './ui/dock.js';
import { buildOverlays, detectInAppBrowser } from './ui/overlays.js';
import { buildTelemetry } from './ui/telemetry.js';
import { STRINGS as S } from './ui/strings.js';
import { maybeShowOnboarding } from './ui/onboarding.js';
import { recordVictory } from './ui/progress.js';
import { createSynth } from './audio/synth.js';

// ---------- §3.11: fail fast with a specific message, before even trying to start ----------
const hudRoot = document.getElementById('hud-root');
const overlays = buildOverlays(document.body);

if (detectInAppBrowser()) {
  overlays.show('compatibility');
} else if (!window.isSecureContext) {
  overlays.layers.compatibility.querySelector('p').textContent =
    S.insecureContextBody;
  overlays.show('compatibility');
} else {
  document.getElementById('start-button').addEventListener('click', boot, { once: true });
}

// ---------- §5.3: filter params are fixed at MindARThree construction — accept URL overrides ----------
function readFilterParamsFromURL() {
  const qs = new URLSearchParams(window.location.search);
  const num = (key, fallback) => (qs.has(key) ? Number(qs.get(key)) : fallback);
  // Confirmed library defaults (vendor/VENDOR.md) — NOT "believed", read from the real source.
  return {
    filterMinCF: num('mincf', 0.001),
    filterBeta: num('beta', 1000),
    warmupTolerance: num('warmup', 5),
    missTolerance: num('miss', 5),
  };
}

let qualityTier = 'MED'; // §6: auto-selected below during SCANNING/PREP, frozen once PLAYING starts
const TIER_PIXEL_RATIO_CAP = { HIGH: 2, MED: 1.5, LOW: 1 };

async function boot() {
  document.getElementById('start-button').hidden = true;
  overlays.show('loading');

  // §3.10: AudioContext must be created/resumed inside the SAME user gesture that starts the camera.
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') await audioCtx.resume();
  const synth = createSynth(audioCtx); // §3.10: hands it the SAME context, never creates its own

  const filterParams = readFilterParamsFromURL();
  const mindarThree = new MindARThree({
    container: document.getElementById('ar-container'),
    // assets/targets.mind now exists — compiled from the user's real example artwork
    // (assets/aegis-ar-map.png — the final demo map). Calibration is in
    // src/config/calibration.js. Balance limitations are documented in
    // NOTES.md "Demo balance notes (final map)".
    imageTargetSrc: './assets/targets.mind',
    ...filterParams,
  });

  // BUG FIX (reported: "Camera Access Needed" shown even though OS/browser camera
  // permission was already granted and no prompt appeared). Root cause: this catch
  // was treating EVERY failure inside mindarThree.start() as a camera-permission
  // problem, and never logged the real error — so there was no way to tell a true
  // getUserMedia failure apart from targets.mind failing to fetch/compile, which is
  // a completely different step inside the SAME start() call (confirmed by reading
  // MindAR's own source: start() is `await this._startVideo(); await this._startAR();`
  // — a failure in EITHER one lands in this one catch).
  //
  // Key fact from that same source read (see vendor/VENDOR.md): when the CAMERA step
  // itself fails, MindAR swallows the real browser error internally — it only
  // console.logs "getUserMedia error" and then calls `reject()` with NO argument.
  // So if our `err` here is genuinely undefined/null, it's that path, and the real
  // reason (NotAllowedError, NotFoundError, already-in-use, etc.) is only visible in
  // the browser console, not to this code. If `err` IS a real Error object, it did
  // NOT come from the camera step — it came from _startAR() (asset loading/compiling
  // targets.mind), which is a much more likely cause of "no permission prompt, but
  // still fails" since permission is normally remembered per-origin after the first grant.
  try {
    await mindarThree.start();
  } catch (err) {
    overlays.hide('loading');
    console.error('[AEGIS-AR] mindarThree.start() failed:', err);
    if (err) {
      // A real Error object means the camera itself started fine — this is an
      // asset-loading/compile failure, not a permission problem. Showing "permission
      // needed" here would be actively misleading, which is exactly what was reported.
      overlays.show('arLoadError');
    } else {
      // err is undefined/null: this is MindAR's own swallowed-error camera path.
      overlays.show('permission'); // §3.11: camera denied / no camera / getUserMedia failure
    }
    return;
  }

  const { renderer, scene, camera } = mindarThree;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, TIER_PIXEL_RATIO_CAP[qualityTier])); // §3.6
  // §3.6: no ACES tone mapping by default — it can desaturate colors against the paper.
  renderer.toneMapping = THREE.NoToneMapping;

  renderer.domElement.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault();
    overlays.layers.compatibility.querySelector('p').textContent =
      S.contextLostBody;
    overlays.show('compatibility'); // §3.11
  });

  const anchor = mindarThree.addAnchor(0); // §3.5: bind directly, zero smoothing wrappers
  const boardRoot = anchor.group;

  overlays.hide('loading');
  overlays.show('scanning');

  const uiState = createStateMachine(onStateChange);
  uiState.boot(); // -> SCANNING

  // §2.4: PAUSED_LOST entered only after 500ms of continuous loss; shorter blips are ignored.
  let pauseLostTimer = null;
  let firstFind = true;

  anchor.onTargetFound = () => {
    telemetry.recordFound();
    if (pauseLostTimer) { clearTimeout(pauseLostTimer); pauseLostTimer = null; }
    if (firstFind) {
      firstFind = false;
      overlays.hide('scanning');
      uiState.onTargetFoundFirstTime(); // -> TITLE
      loadLevel(0);
    } else if (uiState.current === States.PAUSED_LOST) {
      overlays.showRelockCountdown(() => uiState.resumeFromLost());
    }
  };
  anchor.onTargetLost = () => {
    telemetry.recordLost();
    if (uiState.current !== States.PLAYING) return;
    pauseLostTimer = setTimeout(() => {
      uiState.requestPauseLost();
    }, 500);
  };

  // ---------- level state (rebuilt per level; §3.2 keeps this separate from the static vendor/render setup) ----------
  let sim = null;
  let path = null;
  let padPositions = null;
  let board = null;
  let pools = null;
  let dock = null;
  let hologram = null;
  let padInput = null;
  let currentLevelIndex = 0;

  function disposeBoard() {
    if (!board) return;
    disposeEnvironment(scene); // §3.7: dispose the PMREM texture before the next level builds a new one
    if (hologram) {
      // Unlike pools.js's module-level shared geometries/materials (see NOTES.md for why those are
      // deliberately left undisposed), buildHologram() allocates a FRESH canvas/texture/material
      // per level — safe and correct to dispose here, so it is (§3.7).
      hologram.mesh.material.map.dispose();
      hologram.mesh.material.dispose();
      hologram.mesh.geometry.dispose();
    }
    boardRoot.clear(); // Phase 1 simplification: full rebuild per level (levels change rarely, unlike per-frame entities)
    if (padInput) padInput.detach();
  }

  function loadLevel(levelIndex) {
    disposeBoard();
    const level = LEVELS[levelIndex];
    currentLevelIndex = levelIndex;

    path = buildPath(loadWaypoints());
    padPositions = loadPads();
    sim = createSim(level, path, padPositions, TURRETS, ENEMIES);

    buildLighting(boardRoot, qualityTier);
    buildShadowCatcher(boardRoot, qualityTier);
    buildEnvironment(renderer, scene, qualityTier); // §4.5/§6: HIGH/MED only — LOW is a no-op inside this call
    board = buildBoard(boardRoot, path.waypoints, padPositions, level.pads);
    pools = createPools(boardRoot, qualityTier); // tier decides whether blob-shadow pool exists (LOW only)
    hologram = buildHologram(boardRoot); // §3.6/§4.6

    dock = buildDock(document.getElementById('dock'), {
      padIds: level.pads,
      onSelectType: (padId, type) => sim.input({ t: 'swap', pad: padId, type }),
    });
    padInput = attachPadTapInput({
      renderer, camera, padHitMeshes: board.padHitMeshes,
      onPadTap: (padId) => dock.padEls[padId]?.el.click(), // secondary path reuses the dock's own picker (D9)
    });

    uiState.startPrep(); // TITLE/VICTORY/GAMEOVER -> PREP; §2.4 "PREP: tracking loss does nothing"
    // §8: guided LVL01 onboarding only (level index 0); every other level skips straight to PREP's
    // START WAVE button. maybeShowOnboarding itself also no-ops instantly once the player has seen
    // it before (localStorage flag), so this call is always safe to make unconditionally here.
    if (levelIndex === 0) {
      maybeShowOnboarding(hudRoot, dock.padEls, showPrepStartButton);
    } else {
      showPrepStartButton();
    }
  }

  function showPrepStartButton() {
    // §2.1 D6: a single START WAVE affordance. The fuller onboarding overlay (§8) lives in
    // ui/onboarding.js and runs BEFORE this on level 0 only; this button is what it hands off to.
    document.getElementById('prep-start-btn')?.remove(); // guard against a stray button from a previous loadLevel()
    const btn = document.createElement('button');
    btn.id = 'prep-start-btn';
    btn.textContent = S.startWave;
    btn.className = 'overlay__btn';
    btn.style.position = 'absolute';
    btn.style.bottom = 'calc(70px + env(safe-area-inset-bottom))';
    btn.style.left = '50%';
    btn.style.transform = 'translateX(-50%)';
    btn.style.pointerEvents = 'auto';
    btn.addEventListener('click', () => {
      sim.input({ t: 'start' });
      uiState.startWave();
      btn.remove();
    }, { once: true });
    hudRoot.appendChild(btn);
  }

  function onStateChange(next) {
    hudRoot.classList.toggle('quality-high', qualityTier === 'HIGH');
    if (next === States.PAUSED_LOST) overlays.show('relock');
    if (next === States.PLAYING) overlays.hide('relock');
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && uiState.current === States.PLAYING) {
      uiState.requestPauseUser();
      audioCtx.suspend(); // §3.10
    } else if (!document.hidden && uiState.current === States.PAUSED_USER) {
      uiState.resumeFromUser();
      audioCtx.resume();
    }
  });

  // ---------- telemetry (§5.3 Plan D) ----------
  const telemetry = buildTelemetry(hudRoot, document.getElementById('telemetry-pill'));

  // ---------- §6: one-shot quality-tier downgrade check, SCANNING/PREP only, frozen once PLAYING ----------
  let overBudgetSeconds = 0;
  function maybeDowngradeTier(frameMs, dt) {
    if (uiState.current === States.PLAYING) return; // "never change tier mid-wave"
    if (frameMs > 33) { overBudgetSeconds += dt; } else { overBudgetSeconds = 0; }
    if (overBudgetSeconds > 3 && qualityTier !== 'LOW') {
      qualityTier = qualityTier === 'HIGH' ? 'MED' : 'LOW';
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, TIER_PIXEL_RATIO_CAP[qualityTier]));
      overBudgetSeconds = 0;
    }
  }

  // §3.7: warm up shader compilation during SCANNING so the first wave doesn't stall.
  renderer.compile(scene, camera);

  const loop = createLoop({
    onFixedStep(dt) {
      if (uiState.current !== States.PLAYING) return; // D7/§2.4: PAUSED_* and non-combat states freeze the sim
      sim.step(dt);
      const events = sim.drainEvents();
      for (const ev of events) {
        if (ev.type === 'victory') {
          const snap = sim.snapshot();
          const best = recordVictory(LEVELS[currentLevelIndex].id, snap.hearts, snap.time); // §8 optional best-run
          overlays.setVictoryBestRun(best ? S.bestRunLabel(best.hearts, best.timeSec) : null);
          synth.playVictory();
          uiState.victory();
        }
        if (ev.type === 'defeat') { synth.playDefeat(); uiState.defeat(); }
        if (ev.type === 'breach' && navigator.vibrate) navigator.vibrate(80); // §8 haptics
        if (ev.type === 'breach') synth.playBreach();
        if (ev.type === 'fire') synth.playFire(ev.kind);
        if (ev.type === 'hit') synth.playHit();
        if (ev.type === 'kill') synth.playKill();
        if (ev.type === 'swapStart') {
          synth.playSwapStart();
          if (navigator.vibrate) navigator.vibrate(30); // §8: "haptics on breach AND swap where supported"
        }
        // §3.7 pooled FX: spark on every hit, beam-flash ring on a PULSE fire (CANNON/CRYO already
        // have their own visible projectile/aura; PULSE's "shot" would otherwise be invisible since
        // it's modeled as instant hitscan with no projectile mesh of its own).
        if (ev.type === 'hit' && ev.pos) pools.spawnSpark(ev.pos);
        if (ev.type === 'fire' && ev.kind === 'pulse' && ev.pos) pools.spawnBeamFlash(ev.pos);
      }
    },
    onRender(alpha, frameDt) {
      // GENUINE BUG CAUGHT IN PHASE 5 REVIEW (not device-dependent — pure logic): loop.start()
      // below runs unconditionally once boot() reaches it, so renderer.setAnimationLoop fires
      // on the very next frame — which can be BEFORE the camera has ever found the target for
      // the first time (sim/board/dock/pools/hologram are all still null until loadLevel() runs
      // inside onTargetFound's firstFind branch). Without this guard, the very first rendered
      // frame throws on `sim.snapshot()` and the whole app crashes silently behind the loading/
      // scanning overlay — the user would see a frozen screen with no error visible to them.
      // Found by tracing the actual call order, not by running it (no device here to run it on).
      if (!sim) {
        renderer.render(scene, camera);
        // Telemetry and the tier check depend only on loop/video/closure state, never on `sim` —
        // §5.3 explicitly wants the telemetry panel usable DURING scanning, so keep both running
        // in this branch rather than skipping everything until a level exists.
        maybeDowngradeTier(frameDt * 1000, frameDt);
        telemetry.update({ loopTelemetry: loop.telemetry, video: mindarThree.video, filterParams, qualityTier });
        return;
      }
      const snap = sim.snapshot();
      pools.syncFromSnapshot(snap);
      pools.tickFX(frameDt); // §3.7: age/retire sparks + beam flashes using the real frame delta
      hologram.update({
        levelTitle: LEVELS[currentLevelIndex].title,
        hearts: snap.hearts,
        timeSec: snap.time,
        phase: uiState.current,
      });
      dock.sync(snap.pads, snap.time);
      updateCoreVisual(board.core, snap.hearts);
      for (const padId of Object.keys(board.pads)) {
        const padSnap = snap.pads.find((p) => p.id === Number(padId));
        if (padSnap) {
          const locked = snap.time < (padSnap.unlockAt || 0);
          setPadVisualState(board.pads[padId], { type: padSnap.type, locked });
        }
      }
      if (uiState.current === States.VICTORY) overlays.show('victory');
      if (uiState.current === States.GAMEOVER) overlays.show('gameover');

      renderer.render(scene, camera);
      maybeDowngradeTier(frameDt * 1000, frameDt);
      telemetry.update({ loopTelemetry: loop.telemetry, video: mindarThree.video, filterParams, qualityTier });
    },
  });
  loop.start(renderer);

  overlays.layers.victory.querySelector('[data-action="next"]').addEventListener('click', () => {
    overlays.hide('victory');
    loadLevel(Math.min(currentLevelIndex + 1, LEVELS.length - 1));
  });
  overlays.layers.gameover.querySelector('[data-action="retry"]').addEventListener('click', () => {
    overlays.hide('gameover');
    loadLevel(currentLevelIndex);
  });
}
