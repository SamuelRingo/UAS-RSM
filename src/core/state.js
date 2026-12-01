/**
 * AEGIS-AR state machine (Blueprint v2.2 §2.4).
 *
 * Pure logic, no DOM, no Three.js — the UI layer (main.js, overlays.js) reacts
 * to transitions via the onChange callback, it doesn't drive them directly
 * (except for user-initiated ones like a manual pause button or START taps).
 *
 *   BOOT -> SCANNING -> TITLE -> PREP -> PLAYING -> VICTORY | GAMEOVER
 *                                 PLAYING <-> PAUSED_LOST (tracking)
 *                                 PLAYING <-> PAUSED_USER (button, tab hidden)
 *
 * NOTE on the 500ms tracking-loss debounce (§2.4): "entered after the target
 * has been lost for 500ms or more while PLAYING... losses shorter than 500ms
 * are ignored." This class does NOT own that timer itself — it exposes
 * `requestPauseLost()` / `cancelPauseLost()` and main.js is responsible for
 * calling `requestPauseLost()` only after its own 500ms debounce timer fires,
 * and `cancelPauseLost()` immediately on re-find. This keeps the timing
 * concern (a setTimeout, which is a browser/main.js responsibility per the
 * "no timers" rule on the simulation side) out of this otherwise-pure module.
 */

export const States = Object.freeze({
  BOOT: 'BOOT',
  SCANNING: 'SCANNING',
  TITLE: 'TITLE',
  PREP: 'PREP',
  PLAYING: 'PLAYING',
  PAUSED_LOST: 'PAUSED_LOST',
  PAUSED_USER: 'PAUSED_USER',
  VICTORY: 'VICTORY',
  GAMEOVER: 'GAMEOVER',
});

const ALLOWED_TRANSITIONS = {
  BOOT: ['SCANNING'],
  SCANNING: ['TITLE'],
  TITLE: ['PREP'],
  PREP: ['PLAYING'],
  PLAYING: ['PAUSED_LOST', 'PAUSED_USER', 'VICTORY', 'GAMEOVER'],
  PAUSED_LOST: ['PLAYING'], // only resumes to PLAYING (via the 3-2-1 countdown in main.js)
  PAUSED_USER: ['PLAYING'],
  VICTORY: ['TITLE', 'PREP'], // "next level" or replay flows back through TITLE/PREP
  GAMEOVER: ['TITLE', 'PREP'],
};

export function createStateMachine(onChange) {
  let current = States.BOOT;
  let previousBeforePause = null; // only ever PLAYING, recorded so resume always lands correctly

  function transition(next) {
    const allowed = ALLOWED_TRANSITIONS[current] || [];
    if (!allowed.includes(next)) {
      throw new Error(`Illegal state transition: ${current} -> ${next}`);
    }
    const prev = current;
    current = next;
    onChange && onChange(next, prev);
    return current;
  }

  return {
    get current() { return current; },

    boot() { return transition(States.SCANNING); },
    onTargetFoundFirstTime() { return transition(States.TITLE); },
    startPrep() { return transition(States.PREP); },
    startWave() { return transition(States.PLAYING); },

    // §2.4 D7: tracking loss pause — call only after the 500ms debounce elapses in main.js.
    requestPauseLost() {
      if (current !== States.PLAYING) return current; // PREP: tracking loss does nothing (§2.4)
      previousBeforePause = current;
      return transition(States.PAUSED_LOST);
    },
    resumeFromLost() {
      if (current !== States.PAUSED_LOST) return current;
      return transition(States.PLAYING);
    },

    // Manual pause button, or document.hidden.
    requestPauseUser() {
      if (current !== States.PLAYING) return current;
      previousBeforePause = current;
      return transition(States.PAUSED_USER);
    },
    resumeFromUser() {
      if (current !== States.PAUSED_USER) return current;
      return transition(States.PLAYING);
    },

    victory() { return transition(States.VICTORY); },
    defeat() { return transition(States.GAMEOVER); },
    nextLevel() { return transition(States.PREP); },
    restart() { return transition(States.PREP); },
    backToTitle() { return transition(States.TITLE); },
  };
}
