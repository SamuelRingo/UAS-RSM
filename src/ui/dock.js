/**
 * AEGIS-AR bottom dock (Blueprint v2.2 §3.9, §8, D9).
 *
 * D9: the dock is the PRIMARY input path (3D tap-select in core/input.js is
 * secondary) — minimizes reaching/precision taps that would disturb tracking.
 *
 * Per-pad states (§8 "dock feedback", extended per NOTES.md "LVL05 — resolved"
 * downstream to-do): EMPTY, <type>, RECONFIGURING (with a progress ring), and
 * the LOCKED state for a pad gated by levels.js's `padUnlocks`.
 *
 * §3.9 styling rules enforced here via hud.css, not inline: flat semi-opaque
 * backgrounds (no backdrop-filter) by default, 44x44 CSS px minimum tap
 * targets, 12px minimum body text.
 *
 * Phase 4: strings pulled from ui/strings.js (§8 dictionary). §8 "redundant
 * encoding" (silhouette + color + text) is satisfied here by the TEXT label
 * on every type button (TURRET_LABELS) plus boardMesh.js's per-type pad
 * silhouette — this file was already text-labeled since Phase 1, so nothing
 * changed here for that requirement; noted so it's not mistaken for new.
 */
import { STRINGS as S } from './strings.js';

const TURRET_TYPES = ['pulse', 'cryo', 'cannon'];

export function buildDock(container, { padIds, onSelectType }) {
  container.innerHTML = '';
  container.setAttribute('role', 'toolbar');
  container.setAttribute('aria-label', 'Turret dock');

  const padEls = {};
  let openPicker = null; // padId currently showing its type picker, or null

  for (const padId of padIds) {
    const padEl = document.createElement('div');
    padEl.className = 'dock-pad';
    padEl.dataset.padId = String(padId);

    const label = document.createElement('div');
    label.className = 'dock-pad__label';
    label.textContent = S.padLabel(padId);

    const status = document.createElement('div');
    status.className = 'dock-pad__status';
    status.textContent = S.padStatusEmpty;

    const ring = document.createElement('div');
    ring.className = 'dock-pad__ring';
    ring.hidden = true;

    const picker = document.createElement('div');
    picker.className = 'dock-pad__picker';
    picker.hidden = true;
    for (const type of TURRET_TYPES) {
      const btn = document.createElement('button');
      btn.className = `dock-type-btn dock-type-btn--${type}`;
      btn.textContent = S.turretLabel[type];
      btn.setAttribute('aria-label', S.setPadAriaLabel(padId, S.turretLabel[type]));
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onSelectType(padId, type);
        picker.hidden = true;
        openPicker = null;
      });
      picker.appendChild(btn);
    }

    padEl.addEventListener('click', () => {
      if (padEl.classList.contains('dock-pad--locked')) return; // §8: locked pads ignore taps
      if (openPicker !== null && openPicker !== padId) padEls[openPicker].picker.hidden = true;
      picker.hidden = !picker.hidden;
      openPicker = picker.hidden ? null : padId;
    });

    padEl.append(label, status, ring, picker);
    container.appendChild(padEl);
    padEls[padId] = { el: padEl, label, status, ring, picker };
  }

  /**
   * Reflect the simulation's pad snapshot onto the dock. Called once per
   * render frame from main.js, same cadence as render/pools.js's sync.
   * @param padsSnapshot  snapshot().pads (array of {id, type, reconfig, unlockAt})
   * @param simTimeSec    snapshot().time — needed to know if a pad is still locked
   */
  function sync(padsSnapshot, simTimeSec) {
    for (const pad of padsSnapshot) {
      const ui = padEls[pad.id];
      if (!ui) continue;
      const locked = simTimeSec < (pad.unlockAt || 0);
      ui.el.classList.toggle('dock-pad--locked', locked);
      if (locked) {
        ui.status.textContent = S.padStatusLocked(Math.ceil(pad.unlockAt - simTimeSec));
        ui.ring.hidden = true;
      } else if (pad.reconfig > 0) {
        ui.status.textContent = S.padStatusReconfiguring;
        ui.ring.hidden = false;
        ui.ring.style.setProperty('--progress', String(1 - pad.reconfig / 1.5)); // RECONFIG_SECONDS
      } else {
        ui.status.textContent = pad.type ? S.turretLabel[pad.type] : S.padStatusEmpty;
        ui.ring.hidden = true;
      }
    }
  }

  return { sync, padEls };
}
