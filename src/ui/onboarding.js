/**
 * AEGIS-AR onboarding overlay (Blueprint v2.2 §8: "a guided LVL01 overlay
 * (arrows to P1, then PULSE) that appears once and can be dismissible.")
 *
 * This is a thin HTML overlay that points at the REAL dock DOM elements
 * (not a separate illustration) so the arrow always lines up with wherever
 * hud.css actually places the dock — no duplicated layout math to drift
 * out of sync with it.
 *
 * "Appears once": persisted via localStorage with a try/catch, matching the
 * same defensive pattern used by the best-run record (progress.js) — private
 * browsing / storage-disabled contexts must not throw and must not block
 * play, they just mean the tutorial reappears next time, which is harmless.
 */
import { STRINGS as S } from './strings.js';

const STORAGE_KEY = 'aegis-ar:onboarding-seen';

function hasSeenOnboarding() {
  try { return localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
}
function markOnboardingSeen() {
  try { localStorage.setItem(STORAGE_KEY, '1'); } catch { /* storage unavailable — fine, just reappears next time */ }
}

/**
 * @param dockPadEls   dock.js's `padEls` map (buildDock's return value) for the CURRENT level
 * @param onDismiss    called once the player has tapped P1 (or manually dismissed)
 */
export function maybeShowOnboarding(root, dockPadEls, onDismiss) {
  if (hasSeenOnboarding()) { onDismiss(); return null; }

  const p1 = dockPadEls[0];
  const p1El = p1?.el;
  if (!p1El) { onDismiss(); return null; } // defensive: level has no P1 for some reason, skip rather than point at nothing

  const layer = document.createElement('div');
  layer.className = 'onboarding-layer';
  layer.innerHTML = `
    <div class="onboarding-callout" data-step="p1">
      <div class="onboarding-arrow"></div>
      <p>${S.onboardingArrowToP1}</p>
    </div>
    <div class="onboarding-callout" data-step="pulse" hidden>
      <div class="onboarding-arrow"></div>
      <p>${S.onboardingArrowToPulse}</p>
    </div>
    <button type="button" class="overlay__btn onboarding-skip">${S.onboardingDismiss}</button>
  `;
  root.appendChild(layer);

  let activeTarget = p1El;
  const p1Callout = layer.querySelector('[data-step="p1"]');
  const pulseCallout = layer.querySelector('[data-step="pulse"]');
  let activeCallout = p1Callout;

  function positionCalloutAbove(calloutEl, targetEl) {
    const r = targetEl.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    const cx = Math.max(115, Math.min(window.innerWidth - 115, r.left + r.width / 2));
    calloutEl.style.left = `${cx}px`;
    calloutEl.style.top = `${Math.max(60, r.top - 14)}px`;
  }

  function reposition() {
    positionCalloutAbove(activeCallout, activeTarget);
  }
  reposition();

  let cleanedUp = false;
  function cleanup() {
    if (cleanedUp) return;
    cleanedUp = true;
    window.removeEventListener('resize', reposition);
    p1El.removeEventListener('click', p1ClickHandler);
    for (const btn of typeButtons) btn.removeEventListener('click', typeClickHandler);
    layer.remove();
  }

  function finish() {
    markOnboardingSeen();
    cleanup();
    onDismiss();
  }

  layer.querySelector('.onboarding-skip').addEventListener('click', finish);
  window.addEventListener('resize', reposition);

  const typeButtons = Array.from((p1.picker || p1El).querySelectorAll('.dock-type-btn'));
  function typeClickHandler() { finish(); }

  // Advance the tutorial as the player taps P1, and finish once any turret is chosen (or GOT IT).
  function p1ClickHandler() {
    p1Callout.hidden = true;
    pulseCallout.hidden = false;
    activeCallout = pulseCallout;
    const pulseBtn = (p1.picker || p1El).querySelector('.dock-type-btn--pulse');
    activeTarget = pulseBtn || p1El;
    requestAnimationFrame(reposition);
    p1El.removeEventListener('click', p1ClickHandler);
    for (const btn of typeButtons) btn.addEventListener('click', typeClickHandler, { once: true });
  }
  p1El.addEventListener('click', p1ClickHandler);

  return { dispose: cleanup };
}
