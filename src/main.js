/**
 * AEGIS-AR bootstrap — Native Android WebXR Edition (immersive-ar + hit-test + anchors).
 */
import * as THREE from 'three';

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

const A4_WIDTH_M = 0.297;   // 29.7 cm physical A4 landscape width
const A4_HEIGHT_M = 0.210;  // 21.0 cm physical A4 landscape height

const xrOverlay = document.getElementById('xr-overlay');
const hudRoot = document.getElementById('hud-root');
const overlays = buildOverlays(xrOverlay);

function showFatalError(msg) {
  overlays.hide('loading');
  overlays.hide('scanning');
  const p = overlays.layers.compatibility.querySelector('p');
  if (p) p.textContent = msg;
  overlays.show('compatibility');
}

// Prevent HUD/overlay button taps from leaking through as 3D XR select events.
xrOverlay.addEventListener('beforexrselect', (ev) => {
  if (ev.target && ev.target !== xrOverlay) {
    ev.preventDefault();
  }
});

if (detectInAppBrowser()) {
  overlays.show('compatibility');
} else if (!window.isSecureContext || !('xr' in navigator)) {
  showFatalError(
    S.insecureContextBody || 'WebXR AR requires HTTPS in Chrome on an ARCore-supported Android device.'
  );
} else {
  document.getElementById('start-button').addEventListener('click', boot, { once: true });
}

let qualityTier = 'MED';
const TIER_PIXEL_RATIO_CAP = { HIGH: 2, MED: 1.5, LOW: 1 };

function buildA4AlignmentReticle() {
  const group = new THREE.Group();
  group.visible = false;

  const hw = A4_WIDTH_M / 2;
  const hh = A4_HEIGHT_M / 2;

  const borderPts = [
    new THREE.Vector3(-hw, 0.001, -hh),
    new THREE.Vector3(hw, 0.001, -hh),
    new THREE.Vector3(hw, 0.001, hh),
    new THREE.Vector3(-hw, 0.001, hh),
  ];
  const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
  const borderMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
  group.add(new THREE.LineLoop(borderGeo, borderMat));

  const bLen = 0.032;
  const bracketVerts = [
    -hw, 0.002, -hh,  -hw + bLen, 0.002, -hh,
    -hw, 0.002, -hh,  -hw, 0.002, -hh + bLen,
    hw, 0.002, -hh,   hw - bLen, 0.002, -hh,
    hw, 0.002, -hh,   hw, 0.002, -hh + bLen,
    -hw, 0.002, hh,   -hw + bLen, 0.002, hh,
    -hw, 0.002, hh,   -hw, 0.002, hh - bLen,
    hw, 0.002, hh,    hw - bLen, 0.002, hh,
    hw, 0.002, hh,    hw, 0.002, hh - bLen,
    -0.015, 0.002, 0,  0.015, 0.002, 0,
    0, 0.002, -0.015,  0, 0.002, 0.015,
  ];
  const bracketGeo = new THREE.BufferGeometry();
  bracketGeo.setAttribute('position', new THREE.Float32BufferAttribute(bracketVerts, 3));
  const bracketMat = new THREE.LineBasicMaterial({ color: 0x10b981 });
  group.add(new THREE.LineSegments(bracketGeo, bracketMat));

  const fillGeo = new THREE.PlaneGeometry(A4_WIDTH_M, A4_HEIGHT_M);
  fillGeo.rotateX(-Math.PI / 2);
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(fillGeo, fillMat));

  return { group, fillMat };
}

async function boot() {
  document.getElementById('start-button').hidden = true;
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';

  overlays.setLoadingProgress(20);
  overlays.show('loading');

  let session = null;
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    const synth = createSynth(audioCtx);

    const supported = await navigator.xr.isSessionSupported('immersive-ar');
    if (!supported) {
      showFatalError('This browser does not support WebXR immersive-ar. Open in Chrome on an ARCore Android phone.');
      return;
    }

    overlays.setLoadingProgress(50);
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test', 'dom-overlay'],
      optionalFeatures: ['anchors'],
      domOverlay: { root: xrOverlay },
    });

    overlays.setLoadingProgress(75);

    const container = document.getElementById('ar-container');
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: false,
      xrCompatible: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, TIER_PIXEL_RATIO_CAP[qualityTier]));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x000000, 0);
    renderer.setClearAlpha(0);
    renderer.shadowMap.enabled = qualityTier !== 'LOW';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    container.appendChild(renderer.domElement);

    // Three.js r151.3 checks `session.renderState.layers === undefined` to choose
    // classic XRWebGLLayer over XRProjectionLayer. Shadowing `layers` during
    // setSession forces r151.3 onto XRWebGLLayer with proper alpha passthrough.
    Object.defineProperty(session.renderState, 'layers', {
      configurable: true,
      get: () => undefined,
    });
    try {
      await renderer.xr.setSession(session);
    } finally {
      delete session.renderState.layers;
    }

    overlays.setLoadingProgress(90);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.01, 20);

    renderer.domElement.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault();
      showFatalError(S.contextLostBody || 'WebGL context lost.');
    });

    const localRefSpace = await session.requestReferenceSpace('local');
    const viewerRefSpace = await session.requestReferenceSpace('viewer');
    const hitTestSource = await session.requestHitTestSource({ space: viewerRefSpace });

    overlays.setLoadingProgress(100);

    // Root anchor on the physical desk, scaled so 1.0 board unit = 29.7 cm (A4 width)
    const xrAnchorGroup = new THREE.Group();
    xrAnchorGroup.visible = false;
    xrAnchorGroup.scale.setScalar(A4_WIDTH_M);
    scene.add(xrAnchorGroup);

    // Rotate MindAR's vertical XY board flat onto the WebXR XZ desk (+Z becomes +Y up)
    const boardRoot = new THREE.Group();
    boardRoot.rotation.x = -Math.PI / 2;
    xrAnchorGroup.add(boardRoot);

    const reticle = buildA4AlignmentReticle();
    scene.add(reticle.group);

    const telemetryPill = document.getElementById('telemetry-pill');
    const hudTopRight = document.getElementById('hud-top-right');
    const hudStatusEl = document.getElementById('hud-status');
    const pauseBtn = document.getElementById('pause-button');
    const realignBtn = document.getElementById('realign-button');

    if (hudTopRight) {
      hudTopRight.style.flexWrap = 'wrap';
      hudTopRight.style.justifyContent = 'flex-end';
      hudTopRight.style.maxWidth = '56%';
    }

    overlays.hide('loading');
    overlays.show('scanning');

    const uiState = createStateMachine(onStateChange);
    uiState.boot(); // -> SCANNING

    let isAligning = true;
    let hasValidHit = false;
    let lastHitResult = null;
    let xrWorldAnchor = null;
    let firstPlacement = true;

    const placeBtn = document.createElement('button');
    placeBtn.id = 'place-board-btn';
    placeBtn.type = 'button';
    placeBtn.textContent = 'SCANNING SURFACE...';
    placeBtn.className = 'overlay__btn';
    placeBtn.disabled = true;
    placeBtn.style.position = 'absolute';
    placeBtn.style.bottom = 'calc(44px + env(safe-area-inset-bottom))';
    placeBtn.style.left = '50%';
    placeBtn.style.transform = 'translateX(-50%)';
    placeBtn.style.pointerEvents = 'auto';
    placeBtn.style.opacity = '0.6';
    hudRoot.appendChild(placeBtn);

    function setAlignmentMode(active) {
      isAligning = active;
      reticle.group.visible = active && hasValidHit;
      placeBtn.hidden = !active;
      realignBtn.hidden = active || firstPlacement;
      if (active) {
        telemetryPill.textContent = 'ARCORE // ALIGN A4';
        if (!hasValidHit) overlays.show('scanning');
      } else {
        overlays.hide('scanning');
        telemetryPill.textContent = 'ARCORE // LOCKED';
      }
    }

    async function lockBoardToSurface() {
      if (!isAligning || !hasValidHit) return;

      if (xrWorldAnchor) {
        try { xrWorldAnchor.delete(); } catch (_) {}
        xrWorldAnchor = null;
      }

      xrAnchorGroup.position.copy(reticle.group.position);
      xrAnchorGroup.quaternion.copy(reticle.group.quaternion);
      xrAnchorGroup.visible = true;

      if (lastHitResult && typeof lastHitResult.createAnchor === 'function') {
        try {
          xrWorldAnchor = await lastHitResult.createAnchor();
        } catch (err) {
          console.warn('[AEGIS-AR] Optional XRAnchor creation skipped:', err);
        }
      }

      setAlignmentMode(false);

      if (firstPlacement) {
        firstPlacement = false;
        realignBtn.hidden = false;
        uiState.onTargetFoundFirstTime(); // -> TITLE
        loadLevel(0);
      } else if (uiState.current === States.PAUSED_USER) {
        resumeByUser();
      }
    }

    placeBtn.addEventListener('click', lockBoardToSurface);
    session.addEventListener('select', () => {
      if (isAligning && hasValidHit) lockBoardToSurface();
    });

    realignBtn.addEventListener('click', () => {
      if (uiState.current === States.PLAYING) {
        pauseByUser();
      }
      setAlignmentMode(true);
    });

    session.addEventListener('end', () => {
      try { hitTestSource.cancel(); } catch (_) {}
      window.location.reload();
    });

    // ---------- level state ----------
    let sim = null;
    let path = null;
    let padPositions = null;
    let board = null;
    let pools = null;
    let lighting = null;
    let shadowCatcher = null;
    let dock = null;
    let hologram = null;
    let padInput = null;
    let onboarding = null;
    let currentLevelIndex = 0;

    function disposeBoard() {
      overlays.cancelRelockCountdown();
      if (onboarding) { onboarding.dispose(); onboarding = null; }
      if (dock) { dock.destroy(); dock = null; }
      if (padInput) { padInput.detach(); padInput = null; }
      if (!board) return;
      disposeEnvironment(scene);
      if (hologram) { hologram.dispose(); hologram = null; }
      if (pools) { pools.dispose(); pools = null; }
      if (lighting) { lighting.dispose(); lighting = null; }
      if (shadowCatcher) { shadowCatcher.dispose(); shadowCatcher = null; }
      board.dispose();
      board = null;
      boardRoot.clear();
    }

    function loadLevel(levelIndex) {
      disposeBoard();
      const level = LEVELS[levelIndex];
      currentLevelIndex = levelIndex;

      path = buildPath(loadWaypoints());
      padPositions = loadPads();
      sim = createSim(level, path, padPositions, TURRETS, ENEMIES);

      lighting = buildLighting(boardRoot, qualityTier);
      shadowCatcher = buildShadowCatcher(boardRoot, qualityTier);
      buildEnvironment(renderer, scene, qualityTier);
      board = buildBoard(boardRoot, path.waypoints, padPositions, level.pads);
      pools = createPools(boardRoot, qualityTier);
      hologram = buildHologram(boardRoot);

      renderer.compile(scene, camera);

      dock = buildDock(document.getElementById('dock'), {
        padIds: level.pads,
        onSelectType: (padId, type) => sim.input({ t: 'swap', pad: padId, type }),
      });
      padInput = attachPadTapInput({
        renderer,
        camera,
        padHitMeshes: board.padHitMeshes,
        isEnabled: () => !isAligning && xrAnchorGroup.visible,
        onPadTap: (padId) => dock.padEls[padId]?.el.click(),
      });

      uiState.startPrep();
      if (levelIndex === 0) {
        onboarding = maybeShowOnboarding(hudRoot, dock.padEls, showPrepStartButton);
      } else {
        showPrepStartButton();
      }
    }

    function showPrepStartButton() {
      document.getElementById('prep-start-btn')?.remove();
      const btn = document.createElement('button');
      btn.id = 'prep-start-btn';
      btn.type = 'button';
      btn.textContent = S.startWave;
      btn.className = 'overlay__btn';
      btn.style.position = 'absolute';
      btn.style.bottom = 'calc(156px + env(safe-area-inset-bottom))';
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
      hudStatusEl.hidden = next === States.BOOT || next === States.SCANNING;
      pauseBtn.hidden = next !== States.PLAYING;
      if (next !== States.PAUSED_LOST) overlays.hide('relock');
      if (next !== States.PAUSED_USER) overlays.hide('paused');
      if (next === States.PAUSED_LOST) overlays.show('relock');
      if (next === States.PAUSED_USER) overlays.show('paused');
      if (next === States.VICTORY) {
        dock?.closePickers();
        overlays.setVictoryMode({ isFinal: currentLevelIndex === LEVELS.length - 1 });
        overlays.show('victory');
      }
      if (next === States.GAMEOVER) {
        dock?.closePickers();
        overlays.show('gameover');
      }
    }

    function pauseByUser() {
      if (uiState.current !== States.PLAYING) return;
      uiState.requestPauseUser();
      if (audioCtx.state === 'running') audioCtx.suspend();
    }
    function resumeByUser() {
      if (uiState.current !== States.PAUSED_USER) return;
      uiState.resumeFromUser();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    }

    pauseBtn.addEventListener('click', pauseByUser);
    overlays.layers.paused.querySelector('[data-action="resume"]').addEventListener('click', resumeByUser);
    overlays.layers.paused.querySelector('[data-action="restart"]').addEventListener('click', () => {
      overlays.hide('paused');
      if (audioCtx.state === 'suspended') audioCtx.resume();
      loadLevel(currentLevelIndex);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) pauseByUser();
    });

    const telemetry = buildTelemetry(hudRoot, telemetryPill);
    const xrTelemetryMeta = {
      filterMinCF: 'ARCore',
      filterBeta: 'SLAM',
      warmupTolerance: 0,
      missTolerance: 0,
    };

    let overBudgetSeconds = 0;
    function maybeDowngradeTier(frameMs, dt) {
      if (uiState.current === States.PLAYING) return;
      if (frameMs > 33) { overBudgetSeconds += dt; } else { overBudgetSeconds = 0; }
      if (overBudgetSeconds > 3 && qualityTier !== 'LOW') {
        qualityTier = qualityTier === 'HIGH' ? 'MED' : 'LOW';
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, TIER_PIXEL_RATIO_CAP[qualityTier]));
        renderer.shadowMap.enabled = qualityTier !== 'LOW';
        overBudgetSeconds = 0;
      }
    }

    const hitPos = new THREE.Vector3();
    const camWorldPos = new THREE.Vector3();
    const flatForward = new THREE.Vector3();
    const upVec = new THREE.Vector3(0, 1, 0);
    const rotMat = new THREE.Matrix4();

    function updateWebXRTracking(xrFrame, elapsedSec) {
      if (!xrFrame) return;

      if (!isAligning && xrWorldAnchor) {
        const anchorPose = xrFrame.getPose(xrWorldAnchor.anchorSpace, localRefSpace);
        if (anchorPose) {
          xrAnchorGroup.position.set(
            anchorPose.transform.position.x,
            anchorPose.transform.position.y,
            anchorPose.transform.position.z
          );
          xrAnchorGroup.quaternion.set(
            anchorPose.transform.orientation.x,
            anchorPose.transform.orientation.y,
            anchorPose.transform.orientation.z,
            anchorPose.transform.orientation.w
          );
        }
        return;
      }

      if (isAligning) {
        const hitResults = xrFrame.getHitTestResults(hitTestSource);
        if (hitResults.length > 0) {
          const hit = hitResults[0];
          const pose = hit.getPose(localRefSpace);
          if (pose) {
            if (!hasValidHit) {
              overlays.hide('scanning');
            }
            hasValidHit = true;
            lastHitResult = hit;
            reticle.group.visible = true;

            hitPos.set(
              pose.transform.position.x,
              pose.transform.position.y,
              pose.transform.position.z
            );
            reticle.group.position.copy(hitPos);

            const xrCam = renderer.xr.getCamera();
            camWorldPos.setFromMatrixPosition(xrCam.matrixWorld);
            flatForward.subVectors(hitPos, camWorldPos).setY(0);
            if (flatForward.lengthSq() > 1e-5) {
              flatForward.normalize();
              const rightVec = new THREE.Vector3().crossVectors(flatForward, upVec).normalize();
              const backVec = new THREE.Vector3().crossVectors(rightVec, upVec).normalize();
              rotMat.makeBasis(rightVec, upVec, backVec);
              reticle.group.quaternion.setFromRotationMatrix(rotMat);
            }

            reticle.fillMat.opacity = 0.06 + 0.04 * Math.sin(elapsedSec * 4);
            placeBtn.disabled = false;
            placeBtn.style.opacity = '1';
            placeBtn.textContent = 'LOCK BOARD TO A4';
            telemetryPill.textContent = 'SURFACE FOUND // TAP LOCK';
            return;
          }
        }

        if (hasValidHit) {
          overlays.show('scanning');
        }
        hasValidHit = false;
        lastHitResult = null;
        reticle.group.visible = false;
        placeBtn.disabled = true;
        placeBtn.style.opacity = '0.6';
        placeBtn.textContent = 'SCANNING SURFACE...';
        telemetryPill.textContent = 'ARCORE // SCANNING';
      }
    }

    let lastHudStatus = '';
    let elapsedSec = 0;

    const loop = createLoop({
      onFixedStep(dt) {
        if (uiState.current !== States.PLAYING) return;
        sim.step(dt);
        const events = sim.drainEvents();
        for (const ev of events) {
          if (ev.type === 'victory') {
            const snap = sim.snapshot();
            const best = recordVictory(LEVELS[currentLevelIndex].id, snap.hearts, snap.time);
            overlays.setVictoryBestRun(best ? S.bestRunLabel(best.hearts, best.timeSec) : null);
            synth.playVictory();
            uiState.victory();
          }
          if (ev.type === 'defeat') { synth.playDefeat(); uiState.defeat(); }
          if (ev.type === 'breach' && navigator.vibrate) navigator.vibrate(80);
          if (ev.type === 'breach') synth.playBreach();
          if (ev.type === 'fire') synth.playFire(ev.kind);
          if (ev.type === 'hit') synth.playHit();
          if (ev.type === 'kill') synth.playKill();
          if (ev.type === 'swapStart') {
            synth.playSwapStart();
            if (navigator.vibrate) navigator.vibrate(30);
          }
          if (ev.type === 'hit' && ev.pos) pools.spawnSpark(ev.pos);
          if (ev.type === 'fire' && ev.kind === 'pulse' && ev.pos) pools.spawnBeamFlash(ev.pos);
        }
      },
      onRender(alpha, frameDt) {
        elapsedSec += frameDt;
        const xrFrame = renderer.xr.getFrame();
        updateWebXRTracking(xrFrame, elapsedSec);

        if (!sim) {
          renderer.render(scene, camera);
          maybeDowngradeTier(frameDt * 1000, frameDt);
          telemetry.update({ loopTelemetry: loop.telemetry, video: null, filterParams: xrTelemetryMeta, qualityTier });
          return;
        }

        const snap = sim.snapshot();
        pools.syncFromSnapshot(snap);
        pools.tickFX(frameDt);
        hologram.update({
          levelTitle: LEVELS[currentLevelIndex].title,
          hearts: snap.hearts,
          timeSec: snap.time,
          phase: uiState.current,
        });
        const nextStatus = S.hudStatus(LEVELS[currentLevelIndex].id, snap.hearts, snap.remainingEnemies, snap.totalEnemies);
        if (nextStatus !== lastHudStatus) {
          lastHudStatus = nextStatus;
          hudStatusEl.textContent = nextStatus;
        }
        dock.sync(snap.pads, snap.time);
        updateCoreVisual(board.core, snap.hearts, frameDt);
        for (const padId of Object.keys(board.pads)) {
          const padSnap = snap.pads.find((p) => p.id === Number(padId));
          if (padSnap) {
            const locked = snap.time < (padSnap.unlockAt || 0);
            setPadVisualState(board.pads[padId], { type: padSnap.type, locked, reconfig: padSnap.reconfig > 0 });
          }
        }

        renderer.render(scene, camera);
        maybeDowngradeTier(frameDt * 1000, frameDt);
        telemetry.update({ loopTelemetry: loop.telemetry, video: null, filterParams: xrTelemetryMeta, qualityTier });
      },
    });
    loop.start(renderer);

    overlays.layers.victory.querySelector('[data-action="next"]').addEventListener('click', () => {
      overlays.hide('victory');
      const nextIdx = currentLevelIndex + 1 >= LEVELS.length ? 0 : currentLevelIndex + 1;
      loadLevel(nextIdx);
    });
    overlays.layers.gameover.querySelector('[data-action="retry"]').addEventListener('click', () => {
      overlays.hide('gameover');
      loadLevel(currentLevelIndex);
    });
  } catch (err) {
    console.error('[AEGIS-AR] Boot error:', err);
    if (session) {
      try { await session.end(); } catch (_) {}
    }
    showFatalError(`AR Startup Error (${err?.name || 'Error'}): ${err?.message || String(err)}`);
  }
}
