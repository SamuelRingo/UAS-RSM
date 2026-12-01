/**
 * AEGIS-AR telemetry overlay (Blueprint v2.2 §5.3 Plan D — built first in the
 * original plan ordering; here it rides along with Phase 1 since it's cheap
 * and every other tracking plan (A/C/E) depends on being able to read it).
 *
 * "Reveal with a triple tap on the TARGET-00 pill." Shows: render FPS (rolling
 * average + worst frame time), actual videoWidth x videoHeight and
 * track.getSettings() frame rate, current filter values, lost/found counts,
 * quality tier, and JS heap where available (Chrome only).
 *
 * NOTE on "CV solve ms": the blueprint says to "hook the MindAR controller's
 * update path; verify in the pinned version." Verified against the real
 * mind-ar@1.2.5 source (see vendor/VENDOR.md): `Controller.onUpdate` fires
 * once per processed video frame with {type, targetIndex, worldMatrix} but
 * carries NO timestamp of its own. Measuring CV solve time precisely would
 * require patching the vendored controller.js to timestamp around its
 * internal `_detectAndMatch`/`_trackAndUpdate` calls — out of scope for
 * Phase 1; left as a TODO rather than faked with a placeholder number.
 */

const TRIPLE_TAP_WINDOW_MS = 600;

export function buildTelemetry(root, pillEl) {
  const panel = document.createElement('div');
  panel.className = 'telemetry-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="telemetry-row"><span>FPS</span><span data-field="fps">--</span></div>
    <div class="telemetry-row"><span>Worst frame</span><span data-field="worstFrame">--</span></div>
    <div class="telemetry-row"><span>Video res</span><span data-field="videoRes">--</span></div>
    <div class="telemetry-row"><span>Camera fps</span><span data-field="cameraFps">--</span></div>
    <div class="telemetry-row"><span>filterMinCF</span><span data-field="filterMinCF">--</span></div>
    <div class="telemetry-row"><span>filterBeta</span><span data-field="filterBeta">--</span></div>
    <div class="telemetry-row"><span>warmup/miss</span><span data-field="tolerances">--</span></div>
    <div class="telemetry-row"><span>Found/Lost</span><span data-field="foundLost">0 / 0</span></div>
    <div class="telemetry-row"><span>Quality tier</span><span data-field="tier">--</span></div>
    <div class="telemetry-row"><span>JS heap</span><span data-field="heap">--</span></div>
    <button class="telemetry-copy" type="button">Copy JSON</button>
  `;
  root.appendChild(panel);

  let tapTimes = [];
  pillEl.addEventListener('click', () => {
    const now = Date.now();
    tapTimes = tapTimes.filter((t) => now - t < TRIPLE_TAP_WINDOW_MS);
    tapTimes.push(now);
    if (tapTimes.length >= 3) {
      panel.hidden = !panel.hidden;
      pillEl.setAttribute('aria-expanded', String(!panel.hidden));
      tapTimes = [];
    }
  });

  let foundCount = 0, lostCount = 0;
  function recordFound() { foundCount++; }
  function recordLost() { lostCount++; }

  const fields = {};
  panel.querySelectorAll('[data-field]').forEach((el) => { fields[el.dataset.field] = el; });

  let lastSnapshotForExport = {};

  function update({ loopTelemetry, video, filterParams, qualityTier }) {
    fields.fps.textContent = loopTelemetry.fps.toFixed(1);
    fields.worstFrame.textContent = `${loopTelemetry.worstFrameMs.toFixed(1)} ms`;
    if (video) {
      fields.videoRes.textContent = `${video.videoWidth}x${video.videoHeight}`;
      const track = video.srcObject && video.srcObject.getVideoTracks()[0];
      const settings = track && track.getSettings ? track.getSettings() : {};
      fields.cameraFps.textContent = settings.frameRate ? settings.frameRate.toFixed(1) : '--';
    }
    fields.filterMinCF.textContent = String(filterParams.filterMinCF);
    fields.filterBeta.textContent = String(filterParams.filterBeta);
    fields.tolerances.textContent = `${filterParams.warmupTolerance} / ${filterParams.missTolerance}`;
    fields.foundLost.textContent = `${foundCount} / ${lostCount}`;
    fields.tier.textContent = qualityTier;
    if (performance.memory) {
      fields.heap.textContent = `${(performance.memory.usedJSHeapSize / 1048576).toFixed(1)} MB`;
    }

    lastSnapshotForExport = {
      fps: loopTelemetry.fps, worstFrameMs: loopTelemetry.worstFrameMs,
      videoWidth: video?.videoWidth, videoHeight: video?.videoHeight,
      filterParams, foundCount, lostCount, qualityTier,
      heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
      timestamp: new Date().toISOString(),
    };
  }

  panel.querySelector('.telemetry-copy').addEventListener('click', () => {
    navigator.clipboard?.writeText(JSON.stringify(lastSnapshotForExport, null, 2));
  });

  return { update, recordFound, recordLost, panel };
}
