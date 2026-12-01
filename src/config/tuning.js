/**
 * AEGIS-AR tuning constants (Blueprint v2.2 §2.2), as validated by tools/balance.mjs.
 *
 * DEVIATIONS FROM THE BLUEPRINT'S "STARTING VALUES" — each one earned by a failing
 * balance-harness run, per §2.2's own instruction that these are starting points,
 * not final numbers. Record kept here instead of only in chat, per §12's convention.
 *
 *   1. PULSE armorMul: 0.25 -> 0.0
 *      With 0.25, three PULSE pads chipping an Armored Breaker as it passed through
 *      their zones (slow enemy => many hits) added up to lethal damage even with only
 *      one CANNON pad helping — silently defeating LVL04's "no static loadout" test.
 *      PULSE now does zero damage to armored targets: CANNON is the only answer to armor.
 *
 *   2. CANNON shellSpeed: 0.40 -> 0.25 (calibrated to aegis-ar-map.png).
 *      On the real 842x595 switchback map, pads sit at ~0.084-0.100 board units
 *      from the path (rather than 0.125). At shellSpeed 0.40, displacement during
 *      flight was <= 0.026, below splash+radius (0.028), so CANNON hit unslowed
 *      Runners. At shellSpeed 0.25:
 *        - CANNON vs an unslowed Runner (speed 0.105) at min standoff 0.084:
 *          displacement = 0.035 > 0.028 -> MISSES (§2.2 CANNON-miss invariant).
 *        - CANNON vs a CRYO-slowed Runner (speed 0.0504) -> HITS (displacement <= 0.020).
 *        - CANNON vs an unslowed Breaker (speed 0.044) -> HITS (displacement <= 0.025 <= 0.034).
 *
 * All 5 levels' acceptance tests pass as of this revision (verified by
 * tools/balance.mjs). LVL05's fix was a pad-lock mechanic in levels.js /
 * simulation.js, not a change to these numbers — see NOTES.md "LVL05 — resolved".
 * These values ARE still load-bearing for LVL02/03/04 (and now LVL05): do not
 * change them without re-running the FULL suite in tools/balance.mjs.
 */

export const RECONFIG_SECONDS = 1.5;

export const PAD_STANDOFF = 0.125; // board units; see deviation #2 above

export const TURRETS = {
  pulse: {
    range: 0.13,
    cooldown: 0.38,
    damage: 24,
    armorMul: 0.0, // see deviation #1 above (blueprint starting value: 0.25)
  },
  cryo: {
    auraRadius: 0.12,
    pulseInterval: 0.65,
    damage: 10,
    armorMul: 0.5,
    slowMul: 0.48,
    slowDuration: 2.2,
  },
  cannon: {
    range: 0.14,
    cooldown: 1.35,
    damage: 95,
    armorMul: 1.0,
    shellSpeed: 0.25,
    splashRadius: 0.012,
  },
};

export const ENEMIES = {
  drone:   { hp: 110, speed: 0.062, radius: 0.020, armored: false },
  runner:  { hp: 85,  speed: 0.105, radius: 0.016, armored: false },
  breaker: { hp: 280, speed: 0.044, radius: 0.022, armored: true  },
};
