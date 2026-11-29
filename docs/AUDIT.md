# V0.3.0 baseline audit

The production baseline is GitHub main bc71bc510eab9b1b81ccf5c2c9fa9d13a4ca600c and Pages V0.2.1. The local AFE line is c1afd1a, including the nRF52811 source, host tests and CRC-verified transfer. Both descend from 9d08521. The EPD-nRF5 research baseline is 7e3196193997bd6a4644610c41d54a76eff88760. The live Gateway health route returned V0.2.1 and HTTP 200 with the production Pages Origin.

|Priority|Effective baseline behavior|Required correction|
|---|---|---|
|P0|The last V0.2.1 tick18 override renders and calls setTemplate while rotating. setTemplate writes epaper-studio-v01, so playback overwrites the editor and can invalidate a manual send.|Keep editing, preview, playlist, queued frame, last request and panel report separate. Use one foreground scheduler and render a fresh frame by page identity.|
|P0|Public V0.2.1 connect wraps the original connect, while reconnect17 and recovery17 carry separate locks. Notification ownership lives outside the connection lifecycle. A failed discovery can leave stale handles or an undefined error.|Use one session with generation-bound notifications and discovery errors. Route every bitmap through one serialized queue.|
|P0|Legacy 0x19 has no final device BUSY or CRC ACK. AFE verifies both decoded planes and time-bound transactions in 0x44/45. USB charging and GPIO strings cannot identify the MCU or bootloader.|Keep the flag formats, 400×300 encoding, protection window and capability gates. Mark legacy frames as requested.|
|P1|fetchPage21 returns false whenever any source holds its global lock. Earlier syncData17 also blocks unrelated work and changes active state. Late GPS, name lookups and map jobs can publish stale data after a location change.|Deduplicate by provider and key, give each provider its own cooldown, and bind results to the current location and request.|
|P1|fetchData19, getJson, loadImage17 and fetchFlight17 have successive wrappers. ADS-B HTTP 403 and 429 can fall through to redundant requests, while empty lists, unknown coverage and errors are grouped together.|Use one HTTP path with explicit provider outcomes and Retry-After. Restrict transport fallback for provider policy errors.|
|P1|draw17 dispatches to drawFlight20, the replacement drawRain21 and drawSat20. The satellite raster is reassigned. Radar V0.2.1 adds geodesic rings and visual classes but samples from a resized image.|Preserve geodetic features, classify original radar pixels, retain independent overlays and label relative products.|
|P1|The inline renderer uses shared canvas, profile and template state. AFE adds exact masks, eight algorithms and a schema-based widget editor. Surface rendering and BLE submission share globals.|Extract the presentation layer, preserve the bit-plane corpus and add detached just-in-time rendering.|
|P1|Home exposes overlapping automation, sync and device diagnostics. Current safe-area and lab presets are saved under historical keys.|Move existing controls under five main views. Migrate automation and shell settings while retaining the existing settings keys.|
|P1|The Worker validates host/path and Origin and has cache/backoff, but parameters are weakly validated and errors are plain text. The current service-worker version changes the cache key only.|Validate provider parameters and redirects, cap response sizes, scope cache operations to this app, and add explicit updates and backup/reset.|
|P2|External calendar credentials, continuous iOS background radio access, quantitative HKO/SMG products and hardware firmware recovery need separate evidence or configuration.|Provide honest unavailable states and verifiable interfaces. Keep hardware release independent of web release.|

The local profile matches the reported 13-byte configuration, v1.9 flag layout and mini program GPIO ordering. Prior firmware checks demonstrate RTC rollover, interrupted FDS records and receive-side CRC in simulation. The candidate application partition currently has 132 bytes spare, so V0.3.0 Web features use the existing AFE boundary.

## Effective paths after stabilization

|V0.2.1 entry / override chain|V0.3.0 execution|
|---|---|
|`connect` wrappers, `reconnect17`, `recovery17`|`DeviceSession.connect/write/invalidate` own GATT and notifications. `runtime.connect` adds optional sync and reconnect policy. Recovery enters the same scheduling path as other images.|
|`transmit` and `sendStage`|`frame-renderer.transmit` enqueues a request. `performTransfer` renders at start, then `sendStage` selects compatible transport flags and the device-appropriate refresh result.|
|`syncData17` / `fetchPage21`|`source-products.js` maps page to parallel named sources. `DataSources.load` deduplicates or cancels on key change. `PublicHttp` validates each response and controls provider cooldowns.|
|`tick17`, repeated `tick18`, `setRun19`|`ForegroundLoop` owns one timer. `schedulerTick` resolves deadlines, prefetch, playback and retry. `setRun19` updates preferences; the editor stays untouched by playback.|
|`setTemplate`, `render`, `paletteRegion`, `quantTheme16`|`setTemplate` saves only editor selection. Preview and transmission render via `renderFrame`, with independent transient options and the same BWR quantization. The presentation module owns palette and text-layer treatment.|
|`drawFlight20`, `drawRain20` / `drawRain21`, `drawSat20`, `satRaster20`|`geo-views.js` owns one implementation per product. `draw17` dispatches directly. RainViewer and HKO feed relative classes from the original image.|
|`locate21`|`runtime.js` sequences GPS results and reverse geocoding by revision. Each data product rejects a completion from the previous location.|

The original stable `index.html` and Gateway remain available at `bc71bc5`. `e770ca6` records the AFE and deployment-baseline reconciliation.
