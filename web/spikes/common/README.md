# Shared harness for the phase 0 browser spikes

- `Dockerfile`: the spike image `web-browser-spikes:1.65.1-2`.
  - Base `mcr.microsoft.com/playwright:v1.65.1-noble`, pinned by digest `sha256:1507cbfc…f6c7c`. It was published on 2026-11-13 (npm `playwright@1.65.1`: 2026-11-13).
  - npm `playwright@1.65.1`, the same version as the image.
  - `pulseaudio=1:16.1+dfsg1-2ubuntu10.1` (Ubuntu noble-updates, published 2025-01-07). It has a null sink, because Firefox keeps its `AudioContext` suspended when no sound server exists.
- Browser engines in that image: Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2 (the Playwright Linux build of WebKit, not Safari).
- `run.sh <spike> <cmd…>`: runs a command in a container named `web-browser-<spike>`, which uses these mounts:
  - `web/spikes` at `/spikes`;
  - the named volume `web-browser-data` at `/data`, for generated files and browser profiles.

  The container publishes no port. The page server and the browsers run in the same container on 127.0.0.1.
- `server.mjs`: a static server that sends `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.
- `browsers.mjs`: launches each engine.
  - It uses a persistent profile by default. Ephemeral WebKit contexts have no OPFS.
  - Chromium uses SwiftShader, and its fake audio output.
  - Firefox uses PulseAudio.

Run headed with `xvfb-run -a` inside the container. In Docker, WebGL is always software (SwiftShader or llvmpipe).
