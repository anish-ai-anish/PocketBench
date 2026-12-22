# PocketBench

A minimal Android wrapper around a 3-file WebGL electronics workbench (BenchTwin-style). Built entirely on GitHub Actions — no local Android SDK, Gradle or APK toolchain needed.

- **App package:** `com.pocketbench.app`
- **Min / target SDK:** 29 (Android 10) / 34
- **Orientation:** locked to `sensorLandscape`, full-screen edge-to-edge, hardware accelerated
- **Dependencies:** none (framework `Activity` + `WebView` only; no AndroidX, Compose or Material)
- **Bundled 3D meshes:** zero — assets stream on demand from a GitHub raw base URL

## How it works

### 1. Workbench (`app/src/main/assets/`)

Three plain files loaded from `file:///android_asset/index.html`:

| File | Role |
| --- | --- |
| `index.html` | Layout: top bar, 3-pane stage, parts drawer, inspector, bottom dock |
| `style.css` | Dark obsidian/charcoal frosted-glass UI |
| `app.js` | Plain IIFE script (no modules, no imports, no CORS build step) |

- **Manifest first, then on-demand streaming.** On boot `app.js` fetches `manifest.json` from the repo URL in the top-bar input (default `https://raw.githubusercontent.com/anish-ai-anish/benchtwin-assets/master/`). Nothing else is downloaded until a part card is tapped. Tapping a part streams only that part's `.glb`, `pins.json` and starter `.ino` / `_spec.md` (plus `spline_arc.json` for `flex_wire_arc`).
- **Built-in fallback.** A 40-part `FALLBACK_MANIFEST` (metadata only, zero meshes) is compiled into `app.js`. If the remote manifest or a GLB cannot be fetched, the part still places using a runtime-generated placeholder box and synthesized pin names.
- **3-pane viewport.** One WebGL canvas split into a main perspective pane (touch orbit, pinch zoom, tap picking) plus Top and Front orthographic panes. DPR is clamped to `1.25`, rendering is capped at ~30 FPS, and frames only draw when dirty.
- **3ds Max-style wires.** `flex_wire_arc` and pin-to-pin wires are Bezier tubes (16 interpolation steps per segment, 6 radial segments). Selecting a wire shows draggable start / arc / end control points and tangent handles in the main pane, plus **Sag**, **Arc lift** and **Curve** sliders. `flex_wire_arc` applies `spline_arc.json` defaults from the asset repo on placement. Tubes are rebuilt on pointer-up / slider input, disposing the previous GPU buffers first.
- **Inspector & dock.** Multimeter (`V | mA`), pin chips (tap in Wire mode to connect two pins), wire log, and a bottom dock with streamed starter `Code`, `Serial` log and generated `Schematic` SVG.

### 2. `AssetGC` — explicit GPU asset pool

`AssetGC` is a Java-style refcounted GPU buffer pool exposed globally as `window.benchGC` (constructor also available as `window.AssetGC`):

- `refCount` per streamed entry (`acquire` / `release`), keyed by `base::partId`
- byte cap **1.5 MB** with LRU eviction of unreferenced entries
- **45 s TTL** for unreferenced entries plus a manual **Sweep** button (`sweep(true)`)
- **Clear** releases every reference and sweeps the pool
- CPU-side typed arrays are nulled immediately after upload and again on dispose
- `visibilitychange` → `suspend()`: calls `gl.deleteBuffer()` on every pooled + wire buffer, nulls typed arrays, cancels in-flight streams and drops unreferenced entries; returning calls `resume()`, which re-streams only entries still referenced by bench parts
- `contextLost()` / `resume()` handle WebGL context loss/restore
- `stats()` powers the inspector GC HUD and `title` tooltip

The native wrapper calls into this pool on Android lifecycle events:

```kotlin
// MainActivity.onTrimMemory
webView.evaluateJavascript("window.benchGC && window.benchGC.sweep(true);", null)
```

`onPause` / `onResume` also call `benchGC.suspend()` / `benchGC.resume()`.

## Project layout

```
PocketBench/
├── .github/workflows/release-apk.yml   # Build, sign and publish APK to GitHub Releases
├── app/
│   ├── build.gradle.kts                # minSdk 29, targetSdk 34, zero dependencies
│   ├── proguard-rules.pro
│   └── src/main/
│       ├── AndroidManifest.xml         # landscape, INTERNET, hardware acceleration
│       ├── assets/{index.html,style.css,app.js}
│       ├── java/com/pocketbench/app/MainActivity.kt
│       └── res/…
├── build.gradle.kts                    # AGP 8.5.2, Kotlin 1.9.24
├── settings.gradle.kts
├── gradle.properties
├── gradlew / gradlew.bat / gradle/wrapper/  # Gradle 8.7 wrapper
└── README.md
```

## Build & release (GitHub Actions only)

The workflow `.github/workflows/release-apk.yml` runs on **manual dispatch** or on **`v*` tag pushes**. It sets up JDK 17 and Android SDK 34, runs `./gradlew :app:assembleRelease --no-daemon`, zipaligns and signs the APK with `apksigner`, uploads it as a workflow artifact and publishes it to GitHub Releases.

### Required repository secrets

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 of your release keystore (`.jks` / `.keystore`) |
| `KEYSTORE_PASSWORD` | Keystore password |
| `KEY_ALIAS` | Key alias inside the keystore |
| `KEY_PASSWORD` | Key password |

### Creating the keystore and adding secrets

Run these once on any machine with a JDK (or in a temporary Codespace/container) — the keystore itself is never committed:

```bash
keytool -genkeypair -v -keystore pocketbench-release.jks -alias pocketbench \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass '<KEYSTORE_PASSWORD>' -keypass '<KEY_PASSWORD>' \
  -dname "CN=PocketBench, OU=Mobile, O=PocketBench, L=Unknown, ST=Unknown, C=US"

base64 -w 0 pocketbench-release.jks > pocketbench-release.b64   # macOS: base64 -i pocketbench-release.jks -o pocketbench-release.b64

gh secret set ANDROID_KEYSTORE_BASE64 -R anish-ai-anish/PocketBench < pocketbench-release.b64
gh secret set KEYSTORE_PASSWORD -R anish-ai-anish/PocketBench
gh secret set KEY_ALIAS -R anish-ai-anish/PocketBench
gh secret set KEY_PASSWORD -R anish-ai-anish/PocketBench
```

### Triggering a release

```bash
# Manual build → release v0.1.<run_number>
gh workflow run release-apk.yml -R anish-ai-anish/PocketBench

# Or push a version tag → release with that tag name
git tag v1.0.0 && git push origin v1.0.0
```

The signed `PocketBench-<version>.apk` appears under **Releases** (and as a workflow artifact). Sideload it on the Android 10 device (allow install from unknown sources).

## Notes for low-end devices (Helio G80 / Mali-G52 MC2 / 4 GB RAM)

- WebView renders at device DPR clamped to 1.25 and at most ~30 FPS; rendering pauses while the app is hidden.
- Only tapped parts are fetched and uploaded; `AssetGC` keeps total GPU buffers under 1.5 MB and releases everything on backgrounding.
- The app requires network access to stream assets from `raw.githubusercontent.com` (HTTPS). If you fork the asset repo, paste your own raw base URL in the top-bar input and tap **Load**; it is normalized to a trailing slash and `github.com/.../blob/...` URLs are converted to raw URLs automatically.
- `usesCleartextTraffic` is disabled — use HTTPS base URLs.
