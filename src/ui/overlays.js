/**
 * AEGIS-AR 2D overlays (Blueprint v2.2 §2.4, §3.11, §8).
 *
 * §2.4: "Never shake, scale, or move the board root for feedback... Use 2D
 * screen-edge flashes, haptics, and effects on board objects [instead]."
 * Every overlay here is a full-screen HTML layer OUTSIDE the AR canvas —
 * none of it ever touches boardRoot's transform.
 *
 * Phase 4: strings now come from ui/strings.js (§8 localization dictionary),
 * not hardcoded inline.
 */
import { STRINGS as S } from './strings.js';

export function buildOverlays(root) {
  const layers = {};
  for (const name of ['loading', 'scanning', 'relock', 'paused', 'victory', 'gameover', 'compatibility', 'permission', 'arLoadError']) {
    const el = document.createElement('div');
    el.className = `overlay overlay--${name}`;
    el.hidden = true;
    root.appendChild(el);
    layers[name] = el;
  }

  layers.loading.innerHTML = `<div class="overlay__panel"><div class="spinner"></div><p>${S.loading}</p><div class="overlay__progress"><div class="overlay__progress-bar"></div></div></div>`;
  layers.scanning.innerHTML = `<div class="overlay__panel"><div class="board-silhouette"></div><p>${S.scanningTitle}</p></div>`;
  layers.relock.innerHTML = `<div class="overlay__panel overlay__panel--alert"><p class="overlay__title">${S.relockTitle}</p><p class="overlay__countdown" hidden></p></div>`;
  layers.paused.innerHTML = `<div class="overlay__panel"><p class="overlay__title">${S.pausedTitle}</p><div class="overlay__actions"><button class="overlay__btn" data-action="resume">${S.pausedResume}</button><button class="overlay__btn overlay__btn--secondary" data-action="restart">${S.pausedRestart}</button></div></div>`;
  layers.victory.innerHTML = `<div class="overlay__panel"><p class="overlay__title">${S.victoryTitle}</p><p class="overlay__bestrun" hidden></p><button class="overlay__btn" data-action="next">${S.victoryNext}</button></div>`;
  layers.gameover.innerHTML = `<div class="overlay__panel overlay__panel--alert"><p class="overlay__title">${S.gameoverTitle}</p><button class="overlay__btn" data-action="retry">${S.gameoverRetry}</button></div>`;
  layers.compatibility.innerHTML = `<div class="overlay__panel overlay__panel--alert"><p class="overlay__title">${S.compatibilityTitle}</p><p>${S.compatibilityBody}</p></div>`;
  layers.permission.innerHTML = `<div class="overlay__panel overlay__panel--alert"><p class="overlay__title">${S.permissionTitle}</p><p>${S.permissionBody}</p></div>`;
  layers.arLoadError.innerHTML = `<div class="overlay__panel overlay__panel--alert"><p class="overlay__title">${S.arLoadErrorTitle}</p><p>${S.arLoadErrorBody}</p></div>`;

  function show(name) { layers[name].hidden = false; }
  function hide(name) { layers[name].hidden = true; }
  function hideAll() { for (const el of Object.values(layers)) el.hidden = true; }

  let relockInterval = null;

  function cancelRelockCountdown() {
    if (relockInterval !== null) {
      clearInterval(relockInterval);
      relockInterval = null;
    }
    const countdownEl = layers.relock.querySelector('.overlay__countdown');
    if (countdownEl) countdownEl.hidden = true;
  }

  /**
   * §2.4: a 3-2-1 countdown precedes resume after PAUSED_LOST -> PLAYING.
   * §8 "reduced-motion respects prefers-reduced-motion": this countdown is a
   * text swap, not a transform/opacity animation, so there is nothing here
   * that prefers-reduced-motion needs to suppress — unlike the loading
   * spinner, which IS a CSS animation and is already gated in hud.css.
   */
  function showRelockCountdown(onDone) {
    cancelRelockCountdown();
    const countdownEl = layers.relock.querySelector('.overlay__countdown');
    countdownEl.hidden = false;
    let n = 3;
    countdownEl.textContent = String(n);
    relockInterval = setInterval(() => {
      n -= 1;
      if (n <= 0) {
        cancelRelockCountdown();
        hide('relock');
        onDone();
      } else {
        countdownEl.textContent = String(n);
      }
    }, 1000);
  }

  function setLoadingProgress(pct) {
    const bar = layers.loading.querySelector('.overlay__progress-bar');
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  }

  function setVictoryMode({ isFinal }) {
    layers.victory.querySelector('.overlay__title').textContent = isFinal ? S.campaignCompleteTitle : S.victoryTitle;
    layers.victory.querySelector('[data-action="next"]').textContent = isFinal ? S.campaignReplay : S.victoryNext;
  }

  /** §8 optional: show a best-run line on the victory overlay when one exists. */
  function setVictoryBestRun(text) {
    const el = layers.victory.querySelector('.overlay__bestrun');
    if (text) { el.textContent = text; el.hidden = false; } else { el.hidden = true; }
  }

  return {
    layers, show, hide, hideAll,
    showRelockCountdown, cancelRelockCountdown,
    setLoadingProgress, setVictoryMode, setVictoryBestRun,
  };
}

/** §3.11: specific failure-mode messages, not a generic error. */
export function detectInAppBrowser() {
  const ua = navigator.userAgent || '';
  // Known in-app WebView signatures that commonly block getUserMedia (§3.11).
  return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|TikTok/i.test(ua);
}
