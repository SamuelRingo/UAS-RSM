/**
 * AEGIS-AR bootstrap — Landscape WebXR with 2-Corner A4 Fit (NW -> NE).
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

const A4_ASPECT = 595 / 842;   // Exact height/width aspect ratio of A4 - 1(4).png (0.70665)
const DEFAULT_WIDTH_M = 0.297; // 29.7 cm nominal A4 landscape width
const MIN_WIDTH_M = 0.14;      // Guard against accidental double-taps on the same corner
const MAX_WIDTH_M = 0.48;
const HIT_GRACE_SEC = 0.45;    // Hold surface lock across brief 1-frame tap shakes

const xrOverlay = document.getElementById('xr-overlay');
const hudRoot = document.getElementById('hud-root');
const overlays = buildOverlays(xrOverlay);

// Non-blocking portrait orientation hint banner (auto-hides in landscape via CSS)
const landscapeHint = document.createElement('div');
landscapeHint.id = 'landscape-hint';
landscapeHint.textContent = '↻ ROTATE PHONE TO LANDSCAPE FOR A4 ALIGNMENT';
hudRoot.appendChild(landscapeHint);

function showFatalError(msg) {
  overlays.hide('loading');
  overlays.hide('scanning');
  const p = overlays.layers.compatibility.querySelector('p');
  if (p) p.textContent = msg;
  overlays.show('compatibility');
}

// Prevent HUD/overlay taps from firing 3D XR select events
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

/**
 * Builds the 3D alignment visuals:
 *  - cursor: precision tabletop crosshair for picking corners
 *  - pinNW: glowing corner beacon dropped on Top-Left (NW)
 *  - previewBox: unit-width (1.0 x A4_ASPECT) A4 wireframe anchored at NW (0,0,0)
 *    so scaling by `dist` stretches cleanly from NW to NE in real time.
 */
function buildCornerFitVisuals() {
  // 1. Tabletop aim cursor
  const cursor = new THREE.Group();
  cursor.visible = false;

  const crossVerts = [
    -0.018, 0.002, 0,  0.018, 0.002, 0,
    0, 0.002, -0.018,  0, 0.002, 0.018,
  ];
  const crossGeo = new THREE.BufferGeometry();
  crossGeo.setAttribute('position', new THREE.Float32BufferAttribute(crossVerts, 3));
  cursor.add(new THREE.LineSegments(crossGeo, new THREE.LineBasicMaterial({ color: 0x38bdf8 })));

  const ringGeo = new THREE.RingGeometry(0.008, 0.011, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.position.y = 0.0015;
  cursor.add(ringMesh);

  // 2. Top-Left (NW) corner beacon
  const pinNW = new THREE.Group();
  pinNW.visible = false;
  const postGeo = new THREE.CylinderGeometry(0.0025, 0.0025, 0.024, 12);
  const postMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
  const post = new THREE.Mesh(postGeo, postMat);
  post.position.y = 0.012;
  pinNW.add(post);

  const pinBaseGeo = new THREE.RingGeometry(0.007, 0.011, 20);
  pinBaseGeo.rotateX(-Math.PI / 2);
  const pinBase = new THREE.Mesh(pinBaseGeo, postMat);
  pinBase.position.y = 0.002;
  pinNW.add(pinBase);

  // 3. Unit A4 wireframe anchored at Top-Left (0, 0, 0) -> Bottom-Right (1, 0, A4_ASPECT)
  const previewBox = new THREE.Group();
  previewBox.visible = false;

  const w = 1.0;
  const h = A4_ASPECT;
  const borderPts = [
    new THREE.Vector3(0, 0.002, 0),
    new THREE.Vector3(w, 0.002, 0),
    new THREE.Vector3(w, 0.002, h),
    new THREE.Vector3(0, 0.002, h),
  ];
  const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
  previewBox.add(new THREE.LineLoop(borderGeo, new THREE.LineBasicMaterial({ color: 0x10b981 })));

  const b = 0.1;
  const bracketVerts = [
    0, 0.003, 0,  b, 0.003, 0,
    0, 0.003, 0,  0, 0.003, b,
    w, 0.003, 0,  w - b, 0.003, 0,
    w, 0.003, 0,  w, 0.003, b,
    0, 0.003, h,  b, 0.003, h,
    0, 0.003, h,  0, 0.003, h - b,
    w, 0.003, h,  w - b, 0.003, h,
    w, 0.003, h,  w, 0.003, h - b,
  ];
  const bracketGeo = new THREE.BufferGeometry();
  bracketGeo.setAttribute('position', new THREE.Float32BufferAttribute(bracketVerts, 3));
  previewBox.add(new THREE.LineSegments(bracketGeo, new THREE.LineBasicMaterial({ color: 0x38bdf8 })));

  const fillGeo = new THREE.PlaneGeometry(w, h);
  fillGeo.rotateX(-Math.PI / 2);
  fillGeo.translate(w / 2, 0.001, h / 2);
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.10,
    depthWrite: false,
  });
  previewBox.add(new THREE.Mesh(fillGeo, fillMat));

  return { cursor, pinNW, previewBox, fillMat };
}

async function boot() {
  document.getElementById('start-button').hidden = true;
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';

  try {
    if (screen.orientation?.lock) {
      await screen.orientation.lock('landscape').catch(() => {});
    }
  } catch (_) {}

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

    // Shadow session.renderState.layers so Three.js r151.3 uses classic XRWebGLLayer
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
    hudRoot.classList.add('ar-active');

    // Root anchor on the physical desk, scaled dynamically to exact printed paper width
    const xrAnchorGroup = new THREE.Group();
    xrAnchorGroup.visible = false;
    xrAnchorGroup.scale.setScalar(DEFAULT_WIDTH_M);
    scene.add(xrAnchorGroup);

    // Rotate MindAR's vertical XY board flat onto the WebXR XZ desk (+Z becomes +Y up)
    const boardRoot = new THREE.Group();
    boardRoot.rotation.x = -Math.PI / 2;
    xrAnchorGroup.add(boardRoot);

    const fitVisuals = buildCornerFitVisuals();
    scene.add(fitVisuals.cursor);
    scene.add(fitVisuals.pinNW);
    scene.add(fitVisuals.previewBox);

    const telemetryPill = document.getElementById('telemetry-pill');
    const hudTopRight = document.getElementById('hud-top-right');
    const hudStatusEl = document.getElementById('hud-status');
    const pauseBtn = document.getElementById('pause-button');
    const realignBtn = document.getElementById('realign-button');

    // Add a quick FINE-TUNE button next to RE-ALIGN for ±1° / ±1% micro-adjustments
    const finetuneBtn = document.createElement('button');
    finetuneBtn.id = 'finetune-button';
    finetuneBtn.type = 'button';
    finetuneBtn.textContent = 'ADJUST';
    finetuneBtn.className = 'hud-pill-btn';
    finetuneBtn.hidden = true;
    hudTopRight.insertBefore(finetuneBtn, realignBtn);

    overlays.hide('loading');
    overlays.show('scanning');

    const uiState = createStateMachine(onStateChange);
    uiState.boot(); // -> SCANNING

    // Corner-fit state: 0 = picking NW (top-left), 1 = picking NE (top-right)
    let isAligning = true;
    let alignStep = 0;
    let hasValidHit = false;
    let lastHitTimestamp = -999;
    let lastTapMs = 0;
    let pointNW = null;
    let lockedCenter = new THREE.Vector3();
    let lockedBaseQuat = new THREE.Quaternion();
    let lockedWidthM = DEFAULT_WIDTH_M;
    let nudgeYawRad = 0;
    let nudgeScaleMult = 1.0;
    let xrWorldAnchor = null;
    let pendingAnchorPose = null;
    let firstPlacement = true;

    // Bottom bar for 2-corner alignment
    const alignControls = document.createElement('div');
    alignControls.id = 'align-controls';

    const resetCornersBtn = document.createElement('button');
    resetCornersBtn.type = 'button';
    resetCornersBtn.textContent = 'RESET';
    resetCornersBtn.className = 'overlay__btn overlay__btn--secondary';
    resetCornersBtn.hidden = true;
    resetCornersBtn.addEventListener('click', () => {
      alignStep = 0;
      pointNW = null;
      fitVisuals.pinNW.visible = false;
      fitVisuals.previewBox.visible = false;
      resetCornersBtn.hidden = true;
    });

    const cornerActionBtn = document.createElement('button');
    cornerActionBtn.id = 'place-board-btn';
    cornerActionBtn.type = 'button';
    cornerActionBtn.textContent = 'SCANNING DESK...';
    cornerActionBtn.className = 'overlay__btn';
    cornerActionBtn.disabled = true;
    cornerActionBtn.style.opacity = '0.6';

    alignControls.appendChild(resetCornersBtn);
    alignControls.appendChild(cornerActionBtn);
    hudRoot.appendChild(alignControls);

    // Floating micro-nudge strip (shown when user taps ADJUST after locking)
    const nudgeBar = document.createElement('div');
    nudgeBar.id = 'nudge-bar';
    nudgeBar.hidden = true;
    nudgeBar.style.cssText =
      'position:absolute; top:calc(56px + env(safe-area-inset-top)); right:calc(12px + env(safe-area-inset-right));' +
      'display:flex; gap:6px; background:rgba(12,18,26,0.92); padding:6px; border-radius:8px;' +
      'border:1px solid rgba(56,189,248,0.45); pointer-events:auto; z-index:12;';

    const upVec = new THREE.Vector3(0, 1, 0);
    const nudgeQuat = new THREE.Quaternion();

    function applyAnchorTransform() {
      xrAnchorGroup.position.copy(lockedCenter);
      xrAnchorGroup.quaternion.copy(lockedBaseQuat);
      if (nudgeYawRad !== 0) {
        nudgeQuat.setFromAxisAngle(upVec, nudgeYawRad);
        xrAnchorGroup.quaternion.multiply(nudgeQuat);
      }
      xrAnchorGroup.scale.setScalar(lockedWidthM * nudgeScaleMult);
    }

    function makeNudgeBtn(label, onClick) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.className = 'hud-pill-btn';
      b.style.minWidth = '42px';
      b.style.minHeight = '36px';
      b.style.padding = '0 8px';
      b.addEventListener('click', onClick);
      return b;
    }

    nudgeBar.appendChild(makeNudgeBtn('↺1°', () => { nudgeYawRad += Math.PI / 180; applyAnchorTransform(); }));
    nudgeBar.appendChild(makeNudgeBtn('↻1°', () => { nudgeYawRad -= Math.PI / 180; applyAnchorTransform(); }));
    nudgeBar.appendChild(makeNudgeBtn('−1%', () => { nudgeScaleMult = Math.max(0.75, nudgeScaleMult - 0.01); applyAnchorTransform(); }));
    nudgeBar.appendChild(makeNudgeBtn('+1%', () => { nudgeScaleMult = Math.min(1.25, nudgeScaleMult + 0.01); applyAnchorTransform(); }));
    nudgeBar.appendChild(makeNudgeBtn('OK', () => { nudgeBar.hidden = true; }));
    hudRoot.appendChild(nudgeBar);

    finetuneBtn.addEventListener('click', () => {
      nudgeBar.hidden = !nudgeBar.hidden;
    });

    function setAlignmentMode(active) {
      isAligning = active;
      alignStep = 0;
      pointNW = null;
      nudgeBar.hidden = true;

      fitVisuals.cursor.visible = active && hasValidHit;
      fitVisuals.pinNW.visible = false;
      fitVisuals.previewBox.visible = false;

      alignControls.hidden = !active;
      resetCornersBtn.hidden = true;
      realignBtn.hidden = active || firstPlacement;
      finetuneBtn.hidden = active || firstPlacement;

      if (active) {
        telemetryPill.textContent = 'STEP 1/2 // TOP-LEFT';
        if (!hasValidHit) overlays.show('scanning');
      } else {
        overlays.hide('scanning');
        telemetryPill.textContent = 'ARCORE // LOCKED';
      }
    }

    function handleCornerTap() {
      if (!isAligning || !hasValidHit) return;
      const now = performance.now();
      if (now - lastTapMs < 260) return; // debounce accidental double-fire
      lastTapMs = now;

      if (alignStep === 0) {
        // Step 1: Lock Top-Left (NW) corner of the A4 border
        pointNW = fitVisuals.cursor.position.clone();
        fitVisuals.pinNW.position.copy(pointNW);
        fitVisuals.pinNW.visible = true;
        fitVisuals.previewBox.visible = true;
        resetCornersBtn.hidden = false;
        alignStep = 1;
        cornerActionBtn.textContent = '2/2: TAP TOP-RIGHT (NE)';
        telemetryPill.textContent = 'STEP 2/2 // TOP-RIGHT';
        return;
      }

      // Step 2: Lock Top-Right (NE) corner and compute exact scale, angle, and center
      const pointNE = fitVisuals.cursor.position.clone();
      pointNE.y = pointNW.y; // Keep level on the tabletop plane

      const topEdge = new THREE.Vector3().subVectors(pointNE, pointNW);
      const widthM = topEdge.length();

      if (widthM < MIN_WIDTH_M || widthM > MAX_WIDTH_M) {
        cornerActionBtn.textContent = widthM < MIN_WIDTH_M
          ? 'TOO CLOSE — AIM AT TOP-RIGHT'
          : 'TOO WIDE — AIM AT TOP-RIGHT';
        return;
      }

      if (xrWorldAnchor) {
        try { xrWorldAnchor.delete(); } catch (_) {}
        xrWorldAnchor = null;
      }

      const rightVec = topEdge.normalize();
      const backVec = new THREE.Vector3().crossVectors(rightVec, upVec).normalize();
      const rotMat = new THREE.Matrix4().makeBasis(rightVec, upVec, backVec);

      const heightM = widthM * A4_ASPECT;
      lockedCenter
        .copy(pointNW)
        .addScaledVector(rightVec, widthM * 0.5)
        .addScaledVector(backVec, heightM * 0.5);
      lockedBaseQuat.setFromRotationMatrix(rotMat);
      lockedWidthM = widthM;
      nudgeYawRad = 0;
      nudgeScaleMult = 1.0;

      applyAnchorTransform();
      xrAnchorGroup.visible = true;

      pendingAnchorPose = {
        pos: lockedCenter.clone(),
        quat: lockedBaseQuat.clone(),
      };

      setAlignmentMode(false);

      if (firstPlacement) {
        firstPlacement = false;
        realignBtn.hidden = false;
        finetuneBtn.hidden = false;
        uiState.onTargetFoundFirstTime();
        loadLevel(0);
      } else if (uiState.current === States.PAUSED_USER) {
        resumeByUser();
      }
    }

    cornerActionBtn.addEventListener('click', handleCornerTap);

    session.addEventListener('select', () => {
      if (isAligning && hasValidHit) {
        handleCornerTap();
      }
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
      filterBeta: '2-Corner',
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
    const previewEdge = new THREE.Vector3();
    const previewRotMat = new THREE.Matrix4();

    function updateWebXRTracking(xrFrame, elapsedSec) {
      if (!xrFrame) return;

      // 0. Create hardware XRAnchor inside the active XRFrame when requested
      if (pendingAnchorPose) {
        const req = pendingAnchorPose;
        pendingAnchorPose = null;
        if (typeof xrFrame.createAnchor === 'function' && typeof window.XRRigidTransform === 'function') {
          try {
            const xform = new XRRigidTransform(
              { x: req.pos.x, y: req.pos.y, z: req.pos.z, w: 1 },
              { x: req.quat.x, y: req.quat.y, z: req.quat.z, w: req.quat.w }
            );
            xrFrame.createAnchor(xform, localRefSpace).then((anchor) => {
              if (!isAligning) {
                xrWorldAnchor = anchor;
              } else {
                try { anchor.delete(); } catch (_) {}
              }
            }).catch((err) => {
              console.warn('[AEGIS-AR] XRAnchor fallback to local space:', err);
            });
          } catch (_) {}
        }
      }

      // 1. Track locked ARCore world anchor (preserving user micro-nudges)
      if (!isAligning && xrWorldAnchor) {
        const anchorPose = xrFrame.getPose(xrWorldAnchor.anchorSpace, localRefSpace);
        if (anchorPose) {
          lockedCenter.set(
            anchorPose.transform.position.x,
            anchorPose.transform.position.y,
            anchorPose.transform.position.z
          );
          lockedBaseQuat.set(
            anchorPose.transform.orientation.x,
            anchorPose.transform.orientation.y,
            anchorPose.transform.orientation.z,
            anchorPose.transform.orientation.w
          );
          applyAnchorTransform();
        }
        return;
      }

      // 2. While aligning, update the tabletop aim cursor & live A4 stretch preview
      if (isAligning) {
        const hitResults = xrFrame.getHitTestResults(hitTestSource);
        if (hitResults.length > 0) {
          const pose = hitResults[0].getPose(localRefSpace);
          if (pose) {
            const firstHit = !hasValidHit;
            hasValidHit = true;
            lastHitTimestamp = elapsedSec;

            hitPos.set(
              pose.transform.position.x,
              pose.transform.position.y,
              pose.transform.position.z
            );
            if (alignStep === 1 && pointNW) {
              hitPos.y = pointNW.y; // lock cursor to the same tabletop elevation as NW
            }

            if (firstHit) {
              overlays.hide('scanning');
              fitVisuals.cursor.position.copy(hitPos);
            } else {
              fitVisuals.cursor.position.lerp(hitPos, 0.45);
            }
            fitVisuals.cursor.visible = true;

            if (alignStep === 0) {
              cornerActionBtn.disabled = false;
              cornerActionBtn.style.opacity = '1';
              cornerActionBtn.textContent = '1/2: TAP TOP-LEFT (NW)';
              telemetryPill.textContent = 'STEP 1/2 // TOP-LEFT';
            } else if (alignStep === 1 && pointNW) {
              // Stretch the A4 wireframe live between pinned NW and cursor NE
              previewEdge.subVectors(fitVisuals.cursor.position, pointNW);
              const liveWidth = previewEdge.length();
              if (liveWidth > 0.02) {
                const rightVec = previewEdge.normalize();
                const backVec = new THREE.Vector3().crossVectors(rightVec, upVec).normalize();
                previewRotMat.makeBasis(rightVec, upVec, backVec);

                fitVisuals.previewBox.position.copy(pointNW);
                fitVisuals.previewBox.quaternion.setFromRotationMatrix(previewRotMat);
                fitVisuals.previewBox.scale.setScalar(liveWidth);
                fitVisuals.previewBox.visible = true;
                fitVisuals.fillMat.opacity = 0.08 + 0.04 * Math.sin(elapsedSec * 5);
              }
              cornerActionBtn.disabled = false;
              cornerActionBtn.style.opacity = '1';
              cornerActionBtn.textContent = '2/2: TAP TOP-RIGHT (NE)';
              telemetryPill.textContent = 'STEP 2/2 // TOP-RIGHT';
            }
            return;
          }
        }

        if (hasValidHit && (elapsedSec - lastHitTimestamp) < HIT_GRACE_SEC) {
          return;
        }

        if (hasValidHit) {
          overlays.show('scanning');
        }
        hasValidHit = false;
        fitVisuals.cursor.visible = false;
        cornerActionBtn.disabled = true;
        cornerActionBtn.style.opacity = '0.6';
        cornerActionBtn.textContent = 'SCANNING DESK...';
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
