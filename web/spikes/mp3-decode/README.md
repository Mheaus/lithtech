# Spike (e): MP3 decoding in WebAssembly

## Question

The engine decodes MP3 (WAV format tag `0x55`) with mpg123 in one pass, in `mpeg3_decode`
(`runtime/sound/src/sys/openal/openal.cpp:192`). mpg123 has no official Emscripten port. Can mpg123
be built with Emscripten, and how does it compare with minimp3 in output, speed and size?

## Test data

Synthetic only. A survey of the retail `.rez` files (read only, formats only) found these MP3s:

| Archive | Channels | Rate | Bit rate | Count |
|---|---|---|---|---|
| Sound.rez | 1 | 44100 | 64 kbps | 2051 |
| Sound.rez | 2 | 44100 | 128 kbps | 46 |
| Sound.rez | 2 | 44100 | 112 kbps | 23 |
| Sound.rez | 2 | 22050 | 64 kbps | 13 |

That is about 77 MB of MP3 data. `native.sh` generates two matching clips with ffmpeg and LAME:
`mono64.mp3` (10 s, mono, 44.1 kHz, 64 kbps, a sweep with noise) and `stereo128.mp3` (120 s, stereo,
44.1 kHz, 128 kbps).

## How

- `decode.c` has both decoders. The mpg123 path copies the call sequence of `mpeg3_decode` (feed
  mode, 1024-byte output loop, `MPG123_QUIET`). The minimp3 path uses `mp3dec_decode_frame` with
  `MINIMP3_NO_SIMD`.
- Native reference: mpg123 1.33.7 built from the same tarball with gcc in Debian, once with
  `--with-cpu=generic` and once with the default CPU (NEON on arm64).
- Wasm: the same tarball with `emconfigure ./configure --host=wasm32-unknown-emscripten
  --with-cpu=generic --disable-components --enable-libmpg123`, `-O3`. It configures with one warning
  (`Unknown host operating system`) and builds without patches.
- `compare.py` aligns each output against native generic mpg123 (search for the best offset),
  then reports max absolute difference and PSNR.
- Speed: best of 5 decodes, as times realtime, in Node and in Chromium, Firefox and WebKit.

`./run.sh` runs everything in Docker.

Versions:
- mpg123 1.33.7 (2026-08-02), sha256 `31d0e35a…dc03ee`, LGPL 2.1.
- minimp3 commit `142823796ab8efa55e1bf11406028f3be77ecceb` (2026-11-18), CC0.
- `emscripten/emsdk:7.0.1-arm64` (2026-11-21), Node v24.19.0.
- `debian:trixie-20261104-slim` (2026-11-05), apt pinned to the snapshot `20261120T000000Z`:
  ffmpeg 7:7.1.5-0+deb13u1, libmp3lame0 3.100-6+b3, gcc 14.2.0.
- `mcr.microsoft.com/playwright:v1.65.1-noble` and npm `playwright@1.65.1` (2026-11-13).

## Result

**Yes, both work.** mpg123 builds with Emscripten unchanged.

### Output (reference: native mpg123, generic CPU)

| Decoder | mono64 | stereo128 |
|---|---|---|
| native mpg123, NEON | max diff 1, 121.8 dB | max diff 1, 122.5 dB |
| wasm mpg123 | same sample count, max diff 1, 117.7 dB | same sample count, max diff 1, 118.3 dB |
| native minimp3 | +1152 samples, offset 1152, max diff 1, 116.9 dB | +1152 samples, max diff 1, 117.2 dB |
| wasm minimp3 | +1152 samples, offset 1152, max diff 1, 116.8 dB | +1152 samples, max diff 1, 117.2 dB |

All decoders agree to ±1 LSB (rounding). mpg123 is not bit exact across builds, but the difference
cannot be heard. **minimp3's frame API keeps the encoder delay and padding**: 1152 more samples at
the start. mpg123 removes them (gapless, from the LAME tag). On a looped sound, minimp3 would add a
26 ms gap unless the code uses `mp3dec_ex` or trims by hand.

### Speed (times realtime, higher is faster)

| Run | mpg123 mono64 | mpg123 stereo128 | minimp3 mono64 | minimp3 stereo128 |
|---|---|---|---|---|
| native, NEON | 4053 | 2372 | — | — |
| native, generic C | 3131 | 1552 | 3711 | 2280 |
| wasm, Node | 2362 | 1291 | 1784 | 1172 |
| wasm, Chromium | 2229 | 1305 | 1734 | 1198 |
| wasm, Firefox | 1254 | 1237 | 2011 | 1189 |
| wasm, WebKit | 1672 | 1364 | 1676 | 1501 |

Firefox and WebKit time in 1 ms steps, so the short clip is noisy. Wasm mpg123 is about 1.2× slower
than native generic C and 1.8× slower than NEON. A 2-minute stereo track decodes in about 90 ms.
All 77 MB of retail MP3 would decode in roughly 4 s of CPU in total.

### Size (`decode.c` + decoder, `-O3`)

| Build | Raw | gzip | xz |
|---|---|---|---|
| harness only | 20,988 | 10,521 | 9,392 |
| + mpg123 | 269,755 | 121,539 | 89,052 |
| + minimp3 | 53,522 | 27,832 | 23,284 |

The decoder alone is about 249 KB (111 KB gzip) for mpg123 and 33 KB (17 KB gzip) for minimp3.

## Recommendation

**Use mpg123 1.33.7, built from source with `--with-cpu=generic`.** It is a drop-in: `mpeg3_decode`
needs no change, the output matches the Linux build sample for sample in length, and gapless
trimming stays the same. Speed is more than enough. The extra 111 KB gzip is small next to the
engine.

Licence: the repository README describes the engine as a GPL release, and LGPL 2.1 code can be
linked into GPL code. The repository has no licence file, so confirm this before you publish.
Keep minimp3 (CC0) as the fallback if the licence becomes a problem. If you switch, use
`mp3dec_ex` to keep gapless trimming.
