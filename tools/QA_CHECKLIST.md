# AEGIS-AR — Field QA Checklist (Blueprint v2.2 §9.2/§9.3 + Appendix B)

Fill this in as you test on real devices. Nothing in here can be completed
from the build environment — it all requires a printed marker, a phone, and
a browser. Where a step references a mechanism, it points at the exact file/
URL param this project actually implements, not generic advice.

**Before any of this**: `assets/targets.mind` must exist (compiled from your
printed artwork via MindAR's browser compiler — see §7 and the print spec
section below) and the app must be served over HTTPS (or `localhost`, which
browsers treat as a secure context). `index.html` opened via `file://` will
NOT get camera access — use a local server.

---

## 0. Print spec checklist (§7) — do this before anything else

- [ ] Artwork is A4 landscape, 297×210mm, 3508×2480px at 300 DPI
- [ ] Printed at **100% scale**, "fit to page" OFF
- [ ] A 100mm scale bar is on the printout — measure it with a ruler; if it's
      not ~100mm, STOP and fix printer scaling before doing anything else
      (every other coordinate in `src/config/calibration.js` depends on this)
- [ ] Matte paper, 120–160gsm, flat (taped corners or on a clipboard)
- [ ] `targets.mind` was compiled from the EXACT same image file that was
      printed (same pixel dimensions as `SOURCE_W`/`SOURCE_H` in
      `calibration.js` — update those constants if your final artwork differs
      from the 3508×2480 placeholder)
- [ ] A version string is stamped in a corner, matching a `?v=` query param
      on `targets.mind` in `index.html`'s/`main.js`'s asset reference

## 1. Calibration (§4.3) — do this before gameplay testing

- [ ] Build `tools/calibrate.html` (not yet built as of this checklist — see
      NOTES.md). It should let you click pad/waypoint centers on the artwork
      and export the pixel coordinates `calibration.js` currently fabricates.
- [ ] Replace `PLACEHOLDER_WAYPOINTS_PX`/`PLACEHOLDER_PADS_PX` in
      `calibration.js` with the real exported values.
- [ ] Toggle the debug overlay (crosshairs at pads/waypoints) and view
      through the camera: overlay centers should land within ~2mm (~0.007
      board units) of the printed centers. Record the actual offset you see:
      `____ mm`.

## 2. Tracking quality (§5.7) — the numbers that matter most

Prop the phone on a stand, not handheld, for repeatable measurements.

| Metric | How | Target | Your result |
|---|---|---|---|
| Idle jitter | RMS screen-space offset of a pad marker, 10s static | ≤1.5px | _____ |
| Tilt re-convergence | Frames from end of a fast 20° tilt to overlay settling | ≤5 camera frames | _____ |
| Pan offset | Overlay-to-paper offset during constant-speed pan | record | _____ |
| End-to-end latency | 2nd phone films screen at 240fps slow-mo; count frames paper-move→overlay-move | record | _____ |
| Render FPS | Triple-tap the `TARGET-00` pill (top-left) to open telemetry | ≥30 sustained | _____ |
| Soak | 5 minutes of continuous play | no FPS collapse | pass / fail |

**Filter sweep protocol (§5.4)** — the live filter values are fixed at
construction (confirmed from source, see `vendor/VENDOR.md`), so sweep them
via URL params and reload between each test, per `main.js`'s
`readFilterParamsFromURL()`:

```
index.html?beta=1        index.html?beta=10       index.html?beta=100
index.html?beta=1000     index.html?beta=10000    (then fix beta, sweep mincf)
index.html?mincf=0.0001  index.html?mincf=0.0005  index.html?mincf=0.001  index.html?mincf=0.005
```
Record idle jitter + tilt lag at each. Confirmed library defaults (what you
get with no URL params) are `mincf=0.001, beta=1000, warmup=5, miss=5`.
Pick the lowest-lag setting whose idle jitter stays acceptable; write the
chosen values back into `readFilterParamsFromURL()`'s fallbacks once decided.

Use the telemetry panel's **Copy JSON** button after each test run to export
a snapshot — paste results from different phones side by side for comparison.

## 3. Balance (§9.1) — run the ACTUAL harness, not just trust these notes

```
cd aegis_ar
node tools/balance.mjs
node --test tests/simulation.test.js
```
- [ ] `balance.mjs` exits 0 (all 5 levels' acceptance tests pass — this was
      verified by hand-mirroring the logic in a sandbox during development,
      but has never been run in a real Node process; run it for real here)
- [ ] All unit tests pass

## 4. Gameplay / usability (§9.3)

- [ ] A first-time player completes LVL 01 unaided (watch someone who has
      never seen this game play it cold — does the onboarding overlay in
      `ui/onboarding.js` actually guide them, or do they get stuck?)
- [ ] LVL 02–05 each feel like they require the insight their design intends
      (see the table in README/blueprint §2.3) — not trivially easy, not
      impossibly hard
- [ ] The LVL04/05 hot-swap requirement is discoverable without reading the
      blueprint — does a player realize they need to swap, or do they just
      lose and not understand why?

## 5. Robustness (§9.3, §3.11)

- [ ] Deny camera permission on load → see the specific "CAMERA ACCESS
      NEEDED" message (`ui/strings.js`'s `permissionBody`), not a generic error
- [ ] Open the link inside a chat app's in-app browser (Instagram/FB
      Messenger/Line/WeChat/TikTok) → see "BROWSER NOT SUPPORTED" with the
      open-in-Chrome/Safari instruction (`detectInAppBrowser()` in
      `ui/overlays.js` — its UA pattern list may need updating for whatever
      app you actually test with)
- [ ] Rotate the phone mid-game → dock/overlays stay usable, MindAR resizes
      correctly (§3.9's orientation requirement — not deeply tested here)
- [ ] Switch tabs / lock the screen mid-wave → `PAUSED_USER`, audio suspends,
      resuming brings it back correctly (no manual pause BUTTON exists yet —
      see NOTES.md Phase 4 gap — only the automatic tab-hidden trigger)
- [ ] Cover the marker for >500ms mid-wave → `PAUSED_LOST`, "RELOCK ON BOARD",
      a 3-2-1 countdown on re-find, and confirm NO enemies moved/spawned
      while paused
- [ ] Cover the marker for <500ms (a quick wobble) → confirm nothing paused
      (the 500ms debounce in `main.js`'s `anchor.onTargetLost` should ignore it)
- [ ] Let the phone run until warm (thermal throttling) → confirm the §6
      tier auto-downgrade actually kicks in rather than just dropping FPS
      silently (watch the telemetry panel's tier field)

## 6. Performance budgets (§6)

| Item | Budget | Your result |
|---|---|---|
| Render FPS | 30+ mid-range Android, 60 flagship | _____ |
| Draw calls | ≤~100 | _____ (check via browser devtools' GPU/frame inspector) |
| Triangles | ≤~60k | _____ |
| Heap growth over 5 min | ≤10% | _____ (telemetry panel shows JS heap, Chrome only) |

- [ ] Re-run this table on EACH quality tier (force via telemetry panel's
      manual override, or temporarily hardcode `qualityTier` in `main.js`) —
      §6 explicitly calls for re-measuring after every rendering addition,
      and Phase 3 added RoomEnvironment/PMREM + pooled FX since the last
      time any of this was actually measured (never, in this project's case)

## 7. Device matrix (§9.2)

| Device | Browser | Pass/fail notes |
|---|---|---|
| Mid-range Android #1 | Chrome | |
| Mid-range Android #2 | Chrome | |
| Flagship Android | Chrome | |
| iPhone | Safari | |

Also test on at least one device: a link opened inside a chat app, camera
permission denied, rotation, tab switching, low light, glare, warm phone
after 5 minutes.

## 8. Release checklist (Appendix B, expanded)

- [ ] Dependencies vendored and pinned; **open the browser's network tab and
      confirm zero CDN requests** — everything should resolve to `./vendor/`
- [ ] `targets.mind` compiled from the printed artwork; its `?v=` version
      matches the artwork's corner stamp
- [ ] Scale bar on the printout measures 100mm with a ruler
- [ ] Debug overlay aligns within 2mm on all pads
- [ ] `node tools/balance.mjs` exits 0
- [ ] `node --test tests/simulation.test.js` passes
- [ ] Telemetry confirms tracking and FPS targets on every reference device
- [ ] Pause and relock verified; in-app-browser and permission errors verified
- [ ] Audio unlock verified on iOS specifically (Safari's autoplay/gesture
      rules are stricter than Chrome's — confirm the SAME tap that starts the
      camera also produces audible SFX, not just a running-but-silent context)
- [ ] Known limitations documented for whoever runs the demo: no hand
      occlusion (§4.5), the fixed light direction won't match the room,
      antialiasing can't be disabled even on LOW tier (see `lighting.js`'s
      header comment for why), no manual pause button yet (tab-hidden only)
