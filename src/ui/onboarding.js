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
  if (hasSeenOnboarding()) { onDismiss(); return; }

  const p1El = dockPadEls[0]?.el;
  if (!p1El) { onDismiss(); return; } // defensive: level has no P1 for some reason, skip rather than point at nothing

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
    <button class="overlay__btn onboarding-skip">${S.onboardingDismiss}</button>
  `;
  root.appendChild(layer);

  function positionCalloutAbove(calloutEl, targetEl) {
    const r = targetEl.getBoundingClientRect();
    calloutEl.style.left = `${r.left + r.width / 2}px`;
    calloutEl.style.top = `${r.top - 70}px`;
  }

  const p1Callout = layer.querySelector('[data-step="p1"]');
  const pulseCallout = layer.querySelector('[data-step="pulse"]');
  positionCalloutAbove(p1Callout, p1El);

  function finish() {
    markOnboardingSeen();
    layer.remove();
    onDismiss();
  }

  layer.querySelector('.onboarding-skip').addEventListener('click', finish);

  // Advance the tutorial itself as the player actually performs the steps —
  // it watches, it doesn't gate: a player who already knows the game can
  // just hit "GOT IT" immediately via the skip button above.
  const p1ClickHandler = () => {
    p1Callout.hidden = true;
    pulseCallout.hidden = false;
    const pulseBtn = p1El.querySelector('.dock-type-btn--pulse');
    if (pulseBtn) positionCalloutAbove(pulseCallout, pulseBtn);
    p1El.removeEventListener('click', p1ClickHandler);
    const pulseClickHandler = () => { finish(); };
    // one-shot: the picker closes after any type selection (dock.js), so this fires once.
    p1El.querySelector('.dock-type-btn--pulse')?.addEventListener('click', pulseClickHandler, { once: true });
  };
  p1El.addEventListener('click', p1ClickHandler);
}
