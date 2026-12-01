/**
 * AEGIS-AR string dictionary (Blueprint v2.2 §8: "Strings live in one
 * dictionary so localization is possible later.")
 *
 * Every user-facing string in the app should be pulled from here, not
 * hardcoded inline in overlays.js/dock.js/onboarding.js/main.js. This is the
 * ONE file a future localization pass needs to touch.
 */
export const STRINGS = {
  loading: 'Loading AEGIS-AR…',
  scanningTitle: 'Point the camera at the printed schematic and hold steady',
  relockTitle: 'RELOCK ON BOARD',
  pausedTitle: 'PAUSED',
  pausedResume: 'RESUME',
  pausedRestart: 'RESTART LEVEL',
  pauseButton: 'PAUSE',
  victoryTitle: 'SECTOR CLEAR',
  victoryNext: 'NEXT LEVEL',
  campaignCompleteTitle: 'CAMPAIGN COMPLETE',
  campaignReplay: 'REPLAY FROM LVL 01',
  gameoverTitle: 'CORE BREACHED',
  gameoverRetry: 'RETRY',
  statusScanning: 'TARGET-00 // SCANNING',
  statusLocked: 'TARGET-00 // LOCKED',
  hudStatus: (id, hearts, remaining, total) => `LVL 0${id} · ♥ ${hearts}/3 · ${remaining}/${total}`,
  compatibilityTitle: 'BROWSER NOT SUPPORTED',
  compatibilityBody: 'Open this link in Chrome or Safari — not an in-app browser (chat apps often block camera access).',
  insecureContextBody: 'Camera access requires HTTPS. Open this page over a secure connection.',
  contextLostBody: 'Graphics context was lost. Reload the page to restart.',
  permissionTitle: 'CAMERA ACCESS NEEDED',
  permissionBody: 'Allow camera access in your browser settings, then reload.',
  arLoadErrorTitle: 'COULD NOT START AR',
  arLoadErrorBody: 'The camera started, but the target image (targets.mind) failed to load or compile. Check that assets/targets.mind exists and the path is correct — see the browser console for the exact error.',
  startWave: 'START WAVE',
  padLabel: (padId) => `P${padId + 1}`,
  padStatusEmpty: 'EMPTY',
  padStatusLocked: (secondsLeft) => `LOCKED ${secondsLeft}s`,
  padStatusReconfiguring: 'RECONFIGURING',
  turretLabel: { pulse: 'PULSE', cryo: 'CRYO', cannon: 'CANNON' },
  setPadAriaLabel: (padId, typeLabel) => `Set P${padId + 1} to ${typeLabel}`,
  heartsLabel: (hearts) => `HEARTS ${hearts}/3`,
  timeLabel: (sec) => `T+${sec}s`,
  onboardingArrowToP1: 'Tap P1 to select it',
  onboardingArrowToPulse: 'Then choose PULSE to deploy your first turret',
  onboardingDismiss: 'GOT IT',
  bestRunLabel: (hearts, timeSec) => `Best: ${hearts}/3 hearts, ${timeSec.toFixed(1)}s`,
};
