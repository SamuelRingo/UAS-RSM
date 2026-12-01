/**
 * AEGIS-AR fixed-timestep main loop (Blueprint v2.2 §3.4).
 *
 * "Use renderer.setAnimationLoop. Accumulate real delta, clamp to 0.1s, and
 * step the sim at 1/60. Render once per frame, with optional interpolation
 * between sim states." No allocation in the hot path (§3.4) — the accumulator
 * state lives in a closure, not a per-frame object literal.
 */

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.1; // clamp a tab-switch/stall spike so the sim never "catches up" in one jump

export function createLoop({ onFixedStep, onRender }) {
  let accumulator = 0;
  let lastTime = null;
  let running = false;

  // Telemetry hooks (§5.3) read these; kept here since this IS the one place
  // that already measures real frame timing — no separate "duplicate clock."
  let frameCount = 0;
  let fpsWindowStart = 0;
  let fpsWindowFrames = 0;
  let rollingFps = 0;
  let worstFrameMs = 0;
  let worstFrameWindowStart = 0;

  function tick(nowMs) {
    if (!running) return;
    if (lastTime === null) {
      lastTime = nowMs;
      fpsWindowStart = nowMs;
      worstFrameWindowStart = nowMs;
    }
    let frameDt = Math.max(0, (nowMs - lastTime) / 1000);
    lastTime = nowMs;
    if (frameDt > MAX_FRAME_DT) frameDt = MAX_FRAME_DT;

    // --- telemetry bookkeeping (§5.3: rolling FPS average + worst frame time) ---
    frameCount++;
    fpsWindowFrames++;
    if (nowMs - fpsWindowStart >= 1000) {
      rollingFps = fpsWindowFrames / ((nowMs - fpsWindowStart) / 1000);
      fpsWindowFrames = 0;
      fpsWindowStart = nowMs;
    }
    const frameMs = frameDt * 1000;
    if (nowMs - worstFrameWindowStart >= 1000) {
      worstFrameMs = frameMs;
      worstFrameWindowStart = nowMs;
    } else {
      worstFrameMs = Math.max(worstFrameMs, frameMs);
    }

    accumulator += frameDt;
    while (accumulator >= FIXED_DT) {
      onFixedStep(FIXED_DT);
      accumulator -= FIXED_DT;
    }
    const alpha = accumulator / FIXED_DT; // for optional render interpolation
    onRender(alpha, frameDt);
  }

  return {
    start(renderer) {
      running = true;
      lastTime = null;
      accumulator = 0;
      renderer.setAnimationLoop(tick);
    },
    stop(renderer) {
      running = false;
      renderer.setAnimationLoop(null);
    },
    get telemetry() {
      return { fps: rollingFps, worstFrameMs, frameCount };
    },
  };
}
