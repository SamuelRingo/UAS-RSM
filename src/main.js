/**
 * AEGIS-AR bootstrap — Landscape-First Android WebXR Edition.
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

const A4_WIDTH_M = 0.297;     // 29.7 cm physical A4 landscape width
const A4_HEIGHT_M = 0.210;    // 21.0 cm physical A4 landscape height
const HIT_GRACE_SEC = 0.45;   // Keep hit-test lock valid across brief 1-frame tap shakes

// The printed map (aegis-ar-map.png, 842x595 px) has a dark frame whose outer corners are the
// corner blocks (top-left = triangle block, bottom-right = QR block). Measured from the PNG:
// frame spans x 36..806, y 35..560. Board units: 1.0 = image width, so the half-extents are:
const FRAME_HALF_W = (806 - 36) / 2 / 842;    // 0.4572
const FRAME_HALF_H = (560 - 35) / 2 / 842;    // 0.3118
const MARK_SAMPLE_MIN_AGE = 0.10;  // average hits from 0.10-0.40 s BEFORE the tap, so the
const MARK_SAMPLE_MAX_AGE = 0.40;  // finger press itself can't shake the marked point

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

  // Outline of the printed frame (where the corner blocks sit) so the fit can be checked by eye
  const fw = FRAME_HALF_W * A4_WIDTH_M;
  const fh = FRAME_HALF_H * A4_WIDTH_M;
  const framePts = [
    new THREE.Vector3(-fw, 0.0015, -fh),
    new THREE.Vector3(fw, 0.0015, -fh),
    new THREE.Vector3(fw, 0.0015, fh),
    new THREE.Vector3(-fw, 0.0015, fh),
  ];
  group.add(new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(framePts),
    new THREE.LineBasicMaterial({ color: 0xfacc15 })
  ));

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

  // Request landscape orientation lock inside the user gesture where supported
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
    const hudStatusEl = document.getElementById('hud-status');
    const pauseBtn = document.getElementById('pause-button');
    const realignBtn = document.getElementById('realign-button');

    overlays.hide('loading');
    overlays.show('scanning');

    const uiState = createStateMachine(onStateChange);
    uiState.boot(); // -> SCANNING

    let isAligning = true;
    let isLocking = false;
    let hasValidHit = false;
    let lastHitTimestamp = -999;
    let manualYawOffset = 0;
    let xrWorldAnchor = null;
    let pendingAnchorPose = null;
    let firstPlacement = true;

    // ---- Corner-mark calibration ----
    // WebXR on Chrome has no image detection (ARCore Augmented Images is not exposed), so the
    // app cannot "find" the card by itself. Instead the player marks two opposite corner blocks;
    // from those two 3D points we get the card's centre, rotation AND real print scale.
    let calibrated = false;
    let boardScale = A4_WIDTH_M;
    let calibYaw = 0;
    const calibPos = new THREE.Vector3();
    const cornerMarks = [];
    const hitHistory = [];
    const latestHit = new THREE.Vector3();
    let warnText = '';
    let warnUntil = 0;

    const markGeo = new THREE.SphereGeometry(0.005, 12, 8);
    const markMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, depthTest: false });
    const markDots = [new THREE.Mesh(markGeo, markMat), new THREE.Mesh(markGeo, markMat)];
    markDots.forEach((m) => { m.visible = false; m.renderOrder = 10; scene.add(m); });

    // Aiming crosshair at screen centre (that is exactly where the viewer-space hit-test points).
    // Lives in #xr-overlay (no safe-area padding) so it is truly centred.
    const aimCross = document.createElement('div');
    aimCross.id = 'aim-cross';
    aimCross.style.cssText =
      'position:absolute;left:50%;top:50%;width:30px;height:30px;margin:-15px 0 0 -15px;' +
      'pointer-events:none;z-index:7;' +
      'background:linear-gradient(#38bdf8,#38bdf8) center/2px 100% no-repeat,' +
      'linear-gradient(#38bdf8,#38bdf8) center/100% 2px no-repeat;';
    xrOverlay.appendChild(aimCross);

    // Alignment control bar
    const alignControls = document.createElement('div');
    alignControls.id = 'align-controls';

    function makeAlignBtn(id, text, secondary) {
      const b = document.createElement('button');
      b.id = id;
      b.type = 'button';
      b.textContent = text;
      b.className = 'overlay__btn' + (secondary ? ' overlay__btn--secondary' : '');
      return b;
    }
    const redoBtn = makeAlignBtn('redo-corners-btn', 'REDO', true);
    const rotLeftBtn = makeAlignBtn('rotate-left-btn', '\u21BA 1\u00B0', true);
    const rotRightBtn = makeAlignBtn('rotate-right-btn', '\u21BB 1\u00B0', true);
    const placeBtn = makeAlignBtn('place-board-btn', 'SCANNING SURFACE...', false);
    placeBtn.disabled = true;
    placeBtn.style.opacity = '0.6';

    alignControls.append(redoBtn, rotLeftBtn, rotRightBtn, placeBtn);
    hudRoot.appendChild(alignControls);

    function placeLabel() {
      if (calibrated) return 'LOCK BOARD';
      return cornerMarks.length === 0 ? 'MARK \u25B2 CORNER' : 'MARK QR CORNER';
    }
    function pillLabel() {
      if (calibrated) return 'CHECK FIT // NUDGE OR LOCK';
      return cornerMarks.length === 0
        ? 'AIM + AT OUTER CORNER OF \u25B2 BLOCK'
        : 'AIM + AT OUTER CORNER OF QR BLOCK';
    }
    function setAlignText(btnText, pillText) {
      if (placeBtn.textContent !== btnText) placeBtn.textContent = btnText;
      const t = elapsedSec < warnUntil ? warnText : pillText;
      if (telemetryPill.textContent !== t) telemetryPill.textContent = t;
    }
    function refreshAlignUi() {
      const marks = cornerMarks.length;
      rotLeftBtn.hidden = !calibrated;
      rotRightBtn.hidden = !calibrated;
      redoBtn.hidden = marks === 0 && !calibrated;
      aimCross.hidden = calibrated || !isAligning;
      markDots[0].visible = isAligning && marks > 0;
      markDots[1].visible = isAligning && marks > 1;
    }

    // Average the hits from just BEFORE the tap so pressing the button doesn't move the mark
    function sampleHit() {
      const out = new THREE.Vector3();
      let n = 0;
      for (const h of hitHistory) {
        const age = elapsedSec - h.t;
        if (age >= MARK_SAMPLE_MIN_AGE && age <= MARK_SAMPLE_MAX_AGE) { out.add(h.pos); n++; }
      }
      return n === 0 ? latestHit.clone() : out.multiplyScalar(1 / n);
    }

    function computeCalibration() {
      const [p1, p2] = cornerMarks;      // p1 = triangle-block corner, p2 = QR-block corner
      const dx = p2.x - p1.x;
      const dz = p2.z - p1.z;
      const scale = Math.hypot(dx, dz) / (2 * Math.hypot(FRAME_HALF_W, FRAME_HALF_H));
      // Printed at roughly A4 size => scale should be near 0.297 m per board unit.
      if (scale < A4_WIDTH_M * 0.75 || scale > A4_WIDTH_M * 1.15) {
        cornerMarks.length = 0;
        warnText = 'MARKS DO NOT MATCH CARD SIZE // TRY AGAIN';
        warnUntil = elapsedSec + 3;
        return;
      }
      boardScale = scale;
      // Rotation about Y that turns the card's local diagonal into the measured one
      calibYaw = Math.atan2(FRAME_HALF_H, FRAME_HALF_W) - Math.atan2(dz, dx);
      calibPos.set((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, (p1.z + p2.z) / 2);
      manualYawOffset = 0;
      calibrated = true;
      placeBtn.disabled = false;
      placeBtn.style.opacity = '1';
    }

    function resetCornerMarks() {
      cornerMarks.length = 0;
      calibrated = false;
      manualYawOffset = 0;
      reticle.group.visible = false;
      refreshAlignUi();
    }

    function onPlaceButton() {
      if (!isAligning) return;
      if (calibrated) { lockBoardToSurface(); return; }
      if (!hasValidHit) return;
      const mark = sampleHit();
      cornerMarks.push(mark);
      markDots[cornerMarks.length - 1].position.copy(mark);
      if (cornerMarks.length === 2) computeCalibration();
      refreshAlignUi();
    }

    rotLeftBtn.addEventListener('click', () => { manualYawOffset += Math.PI / 180; });
    rotRightBtn.addEventListener('click', () => { manualYawOffset -= Math.PI / 180; });
    redoBtn.addEventListener('click', resetCornerMarks);
    refreshAlignUi(); // initial state: crosshair on, REDO/nudge buttons hidden

    function setAlignmentMode(active) {
      isAligning = active;
      isLocking = false;
      alignControls.hidden = !active;
      realignBtn.hidden = active || firstPlacement;
      if (active) {
        resetCornerMarks();
        if (!hasValidHit) overlays.show('scanning');
      } else {
        reticle.group.visible = false;
        overlays.hide('scanning');
        telemetryPill.textContent = 'ARCORE // LOCKED';
      }
      refreshAlignUi();
    }

    function lockBoardToSurface() {
      if (!isAligning || !calibrated || isLocking) return;
      isLocking = true;

      // Release prior anchor if re-aligning
      if (xrWorldAnchor) {
        try { xrWorldAnchor.delete(); } catch (_) {}
        xrWorldAnchor = null;
      }

      // Snap board to the calibrated card pose (+ any manual nudge) and the measured print scale
      xrAnchorGroup.position.copy(reticle.group.position);
      xrAnchorGroup.quaternion.copy(reticle.group.quaternion);
      xrAnchorGroup.scale.setScalar(boardScale);
      xrAnchorGroup.visible = true;

      // Queue hardware XRAnchor creation inside the next active XRFrame
      pendingAnchorPose = {
        pos: reticle.group.position.clone(),
        quat: reticle.group.quaternion.clone(),
      };

      setAlignmentMode(false);

      if (firstPlacement) {
        firstPlacement = false;
        realignBtn.hidden = false;
        uiState.onTargetFoundFirstTime();
        loadLevel(0);
      } else if (uiState.current === States.PAUSED_USER) {
        resumeByUser();
      }
    }

    placeBtn.addEventListener('click', onPlaceButton);

    // Tap-anywhere-to-lock was removed: while fine-checking the fit, a stray tap would lock it.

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

    const upVec = new THREE.Vector3(0, 1, 0);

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
              console.warn('[AEGIS-AR] XRAnchor creation fallback to local space:', err);
            });
          } catch (err) {
            console.warn('[AEGIS-AR] XRRigidTransform fallback:', err);
          }
        }
      }

      // 1. Track locked ARCore world anchor pose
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

      // 2. While aligning
      if (isAligning) {
        // Calibrated: pose comes from the two corner marks, not from live hit-testing
        if (calibrated) {
          reticle.group.position.copy(calibPos);
          reticle.group.quaternion.setFromAxisAngle(upVec, calibYaw + manualYawOffset);
          reticle.group.scale.setScalar(boardScale / A4_WIDTH_M);
          reticle.group.visible = true;
          reticle.fillMat.opacity = 0.06 + 0.04 * Math.sin(elapsedSec * 4);
          setAlignText(placeLabel(), pillLabel());
          return;
        }

        reticle.group.visible = false;
        const hitResults = xrFrame.getHitTestResults(hitTestSource);
        if (hitResults.length > 0) {
          const pose = hitResults[0].getPose(localRefSpace);
          if (pose) {
            const firstHit = !hasValidHit;
            hasValidHit = true;
            lastHitTimestamp = elapsedSec;
            latestHit.set(
              pose.transform.position.x,
              pose.transform.position.y,
              pose.transform.position.z
            );
            hitHistory.push({ t: elapsedSec, pos: latestHit.clone() });
            while (hitHistory.length && elapsedSec - hitHistory[0].t > 0.6) hitHistory.shift();
            if (firstHit) overlays.hide('scanning');
            placeBtn.disabled = false;
            placeBtn.style.opacity = '1';
            setAlignText(placeLabel(), pillLabel());
            return;
          }
        }

        // Keep the aim valid during short hit-test blips (< 450 ms)
        if (hasValidHit && (elapsedSec - lastHitTimestamp) < HIT_GRACE_SEC) {
          return;
        }

        if (hasValidHit) {
          overlays.show('scanning');
        }
        hasValidHit = false;
        hitHistory.length = 0;
        placeBtn.disabled = true;
        placeBtn.style.opacity = '0.6';
        setAlignText('SCANNING SURFACE...', 'ARCORE // SCANNING');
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
