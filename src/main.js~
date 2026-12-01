/**
 * AEGIS-AR bootstrap — Native Android WebXR Edition (immersive-ar + hit-test + anchors).
 *
 * Fixes included:
 *  1. Forces classic XRWebGLLayer in Three.js r151.3 (prevents Android Chrome's
 *     XRProjectionLayer opaque-black compositing bug in immersive-ar).
 *  2. Sets xrCompatible: true, antialias: false, and transparent html root on XR start.
 *  3. Hides the 2D CSS scanning silhouette as soon as the 3D A4 hit-test reticle locks.
 *  4. Wraps #hud-top-right on narrow portrait Android screens so pills never collide.
 *  5. Passes safe WebXR metadata to telemetry.update() so triple-tap stats never throw.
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

// Prevent HUD/overlay button taps from leaking through as 3D XR select events.
xrOverlay.addEventListener('beforexrselect', (ev) => {
  if (ev.target && ev.target !== xrOverlay) {
    ev.preventDefault();
  }
});

if (detectInAppBrowser()) {
  overlays.show('compatibility');
} else if (!window.isSecureContext || !('xr' in navigator)) {
  overlays.layers.compatibility.querySelector('p').textContent =
    S.insecureContextBody || 'WebXR AR requires HTTPS in Chrome on an ARCore-supported Android device.';
  overlays.show('compatibility');
} else {
  document.getElementById('start-button').addEventListener('click', boot, { once: true });
}

let qualityTier = 'MED';
const TIER_PIXEL_RATIO_CAP = { HIGH: 2, MED: 1.5, LOW: 1 };

/**
 * Build a 1:1 physical A4 (29.7 cm x 21.0 cm) alignment reticle so the player
 * can snap the 3D battlefield directly onto their printed A4 tactical map.
 */
function buildA4AlignmentReticle() {
  const group = new THREE.Group();
  group.visible = false;

  const hw = A4_WIDTH_M / 2;
  const hh = A4_HEIGHT_M / 2;

  // Outer A4 border outline
  const borderPts = [
    new THREE.Vector3(-hw, 0.001, -hh),
    new THREE.Vector3(hw, 0.001, -hh),
    new THREE.Vector3(hw, 0.001, hh),
    new THREE.Vector3(-hw, 0.001, hh),
  ];
  const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
  const borderMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
  group.add(new THREE.LineLoop(borderGeo, borderMat));

  // Bold corner brackets + center crosshair
  const bLen = 0.032;
  const bracketVerts = [
    // NW
    -hw, 0.002, -hh,  -hw + bLen, 0.002, -hh,
    -hw, 0.002, -hh,  -hw, 0.002, -hh + bLen,
    // NE
    hw, 0.002, -hh,   hw - bLen, 0.002, -hh,
    hw, 0.002, -hh,   hw, 0.002, -hh + bLen,
    // SW
    -hw, 0.002, hh,   -hw + bLen, 0.002, hh,
    -hw, 0.002, hh,   -hw, 0.002, hh - bLen,
    // SE
    hw, 0.002, hh,    hw - bLen, 0.002, hh,
    hw, 0.002, hh,    hw, 0.002, hh - bLen,
    // Center crosshair
    -0.015, 0.002, 0,  0.015, 0.002, 0,
    0, 0.002, -0.015,  0, 0.002, 0.015,
  ];
  const bracketGeo = new THREE.BufferGeometry();
  bracketGeo.setAttribute('position', new THREE.Float32BufferAttribute(bracketVerts, 3));
  const bracketMat = new THREE.LineBasicMaterial({ color: 0x10b981 });
  group.add(new THREE.LineSegments(bracketGeo, bracketMat));

  // Subtle translucent fill plane
  const fillGeo = new THREE.PlaneGeometry(A4_WIDTH_M, A4_HEIGHT_M);
  fillGeo.rotateX(-Math.PI / 2);
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
  });
  const fillMesh = new THREE.Mesh(fillGeo, fillMat);
  group.add(fillMesh);

  return { group, fillMat };
}

async function boot() {
  document.getElementById('start-button').hidden = true;
  overlays.setLoadingProgress(20);
  overlays.show('loading');

  // AudioContext must be created/resumed inside the same user gesture that starts WebXR.
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') await audioCtx.resume();
  const synth = createSynth(audioCtx);

  let session = null;
  try {
    const supported = await navigator.xr.isSessionSupported('immersive-ar');
    if (!supported) {
      overlays.hide('loading');
      overlays.layers.compatibility.querySelector('p').textContent =
        'This browser does not support WebXR immersive-ar. Open in Chrome on an ARCore Android phone.';
      overlays.show('compatibility');
      return;
    }

    overlays.setLoadingProgress(55);
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test', 'dom-overlay'],
      optionalFeatures: ['anchors'],
      domOverlay: { root: xrOverlay },
    });
  } catch (err) {
    overlays.hide('loading');
    console.error('[AEGIS-AR] WebXR session request failed:', err);
    if (err?.name === 'NotAllowedError') {
      overlays.show('permission');
    } else {
      overlays.show('compatibility');
    }
    return;
  }

  overlays.setLoadingProgress(85);

  // Ensure root document never paints opaque black behind WebXR DOM overlay
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';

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

  // Force Three.js r151.3 to use classic XRWebGLLayer instead of XRProjectionLayer
  // (avoids the Android Chrome opaque-black compositing bug in immersive-ar).
  const XRBindingProto = window.XRWebGLBinding?.prototype;
  const origCreateProjectionLayer = XRBindingProto?.createProjectionLayer;
  if (XRBindingProto && origCreateProjectionLayer) {
    delete XRBindingProto.createProjectionLayer;
  }
  try {
    await renderer.xr.setSession(session);
  } finally {
    if (XRBindingProto && origCreateProjectionLayer) {
      XRBindingProto.createProjectionLayer = origCreateProjectionLayer;
    }
  }
  overlays.setLoadingProgress(100);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.01, 20);

  window.addEventListener('resize', () => {
    if (renderer.xr.isPresenting) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  renderer.domElement.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault();
    overlays.layers.compatibility.querySelector('p').textContent = S.contextLostBody;
    overlays.show('compatibility');
  });

  // WebXR reference spaces & hit-test source
  const localRefSpace = await session.requestReferenceSpace('local');
  const viewerRefSpace = await session.requestReferenceSpace('viewer');
  const hitTestSource = await session.requestHitTestSource({ space: viewerRefSpace });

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

  // Prevent top-right pills from overlapping #telemetry-pill on 360px portrait Android screens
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

  // Floating action button for locking the 29.7 x 21.0 cm reticle onto the A4 sheet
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
    xrAnchorGroup.quaternion.copy(reticle.group.quaternion
