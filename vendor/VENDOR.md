# Vendored dependencies — provenance and version-pin rationale

Per Blueprint v2.2 §3.1, dependencies are vendored here instead of loaded from a
CDN. Everything under this folder was downloaded directly from its real
publisher (jsdelivr, serving the actual npm/GitHub-released files) — nothing
here is hand-written or guessed.

```
vendor/
├── three/
│   ├── three.module.js                          three@0.151.3 core
│   └── addons/
│       ├── renderers/CSS3DRenderer.js            three@0.151.3 addon
│       └── utils/BufferGeometryUtils.js          three@0.151.3 addon
└── mind-ar/
    ├── mindar-image-three.prod.js                mind-ar@1.2.5 (pinned by v1)
    ├── controller-mGt1s8dJ.js                    mind-ar's own chunk (tf.js + CV engine bundled in)
    └── ui-fBadYuor.js                             mind-ar's own chunk (loading/scanning/error UI strings)
```

## Why three@0.151.3, not a newer version — resolves a §3.1 "verify" flag

The blueprint says: *"Pin three to the version MindAR's three build was tested
against (check the mind-ar package metadata); never use floating versions."*
`mind-ar@1.2.5`'s `package.json` only states `"three": ">=0.136.0"` as a peer
dependency — no upper bound, so metadata alone doesn't tell you a safe version.

**Checked the actual published source instead of trusting the peer-dep range.**
`mind-ar@1.2.5`'s three.js wrapper (both its `src/image-target/three.js` and the
published `dist/mindar-image-three.prod.js`) does:
```js
import { ..., sRGBEncoding, ... } from "three";
```
`sRGBEncoding` was **removed from three.js in r152** (the April 2023 color-management
rewrite — confirmed by inspecting three's own `build/three.module.js` export list
at both 0.151.3, where it's still exported, and checking the r152 release notes,
which describe the renaming to `SRGBColorSpace`/`NoColorSpace`). Importing a name
that doesn't exist from an ES module is a hard failure under strict ESM semantics
(not a silent `undefined`) — so **any three.js ≥ 0.152.0 breaks mind-ar@1.2.5's
three.js integration outright**, regardless of what the peer-dependency range
claims. This is NOT hypothetical: a popular community example found while
researching this (a GitHub "URME-Mirror" / face-tracking demo) pins
`three@0.160.0` alongside `mind-ar@1.2.5` — that combination would fail to load.

**0.151.3 was chosen because it's the newest release that still exports
`sRGBEncoding`** (verified directly against its downloaded `three.module.js`,
not assumed), while still satisfying mind-ar's own `>=0.136.0` peer requirement.

This also resolves the other related "verify" flags in §3.7 / §4.5:
- `BufferGeometryUtils`'s merge function is named **`mergeGeometries`** at this
  version (verified directly in the downloaded file) — older three releases
  called it `mergeBufferGeometries`. Use `mergeGeometries`, not the older name.
- `three/addons/renderers/CSS3DRenderer.js` must be vendored too — it's an
  internal dependency of `mindar-image-three.prod.js` itself (used for its
  CSS-anchor feature, which this project doesn't use directly, but the import
  must still resolve or the module fails to load at all).

## Confirmed MindARThree API surface (not guessed — read from the real source)

```js
const mindarThree = new MindARThree({
  container, imageTargetSrc,          // required
  filterMinCF, filterBeta,            // §5.4 — FIXED at construction, no live setter (see below)
  warmupTolerance, missTolerance,     // §5.4
  userDeviceId, environmentDeviceId,  // front/back camera selection
});
const anchor = mindarThree.addAnchor(0);   // { group, targetIndex, onTargetFound, onTargetLost, onTargetUpdate }
anchor.onTargetFound = () => { ... };      // plain callback properties, not addEventListener
anchor.onTargetLost  = () => { ... };
const { renderer, scene, camera } = mindarThree;
await mindarThree.start();                 // requests camera, begins CV loop
mindarThree.stop();                        // stops camera tracks, removes <video> — NOT a pause
mindarThree.switchCamera();                // literally calls stop() then start()
```

**Resolves §5.3's "verify" flag — filter params ARE fixed at construction,
confirmed by reading `Controller`'s constructor**: `filterMinCF`/`filterBeta`/
`warmupTolerance`/`missTolerance` are read once in the constructor and stored;
there is no setter and no way to change them on a live instance. The blueprint's
own fallback plan — "accept `?mincf=&beta=&warmup=&miss=` URL parameters and
reload, rather than promising live sliders" — is therefore the ONLY correct
approach, not just a cautious fallback. Implemented in `src/main.js`.

**Resolves §3.4 / §5.4's "verify the API" flag for pause/unpause — there is no
such API in 1.2.5.** `stop()` fully tears down the camera (stops every
`MediaStreamTrack`, removes the `<video>` element); there is no `pause()` /
`resume()` pair. `PAUSED_USER`/`PAUSED_LOST` (§2.4) are therefore implemented by
freezing only the SIMULATION step in `main.js`'s `onFixedStep` (gated on the UI
state being `PLAYING`) — not by stopping `renderer.setAnimationLoop` itself.
Rendering keeps running continuously: `renderer.render(scene, camera)` costs
little when nothing in the scene is changing, MindAR's own camera/CV loop
keeps running underneath regardless (cheap: it's just idling on an unused
video frame either way), and this avoids the restart/jank of repeatedly
stopping and re-starting `setAnimationLoop`. What actually resumes things
later without a full re-scan is simply that `onTargetFound` fires again and
the UI state machine lets `onFixedStep` start stepping the sim once more.

**Confirmed library defaults** (read directly from `Controller`'s source, not
"believed" as the blueprint flags them): `filterMinCF = 0.001`, `filterBeta =
1000`, `warmupTolerance = 5`, `missTolerance = 5`. This confirms the blueprint's
own diagnosis in §0.1/§5.1: v1's `filterMinCF: 0.0001, filterBeta: 0.001` are
both roughly 1000x and 1,000,000x below these real defaults respectively —
consistent with "behaves like a fixed heavy low-pass filter."

## What's still unverifiable without a device

All of the above is confirmed from the real published source code. What it does
NOT tell us: how this feels or performs on an actual phone, under an actual
printed marker, at actual camera distances. The idle-jitter / tilt-lag numbers
in §5.7 still require Phase 0/Plan A's measured sweep on real hardware.
