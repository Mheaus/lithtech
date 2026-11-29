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

That is about 77 MB of MP3 data. **None of the 2,133 retail MP3 streams starts with a Xing, Info or
LAME header frame.** `native.sh` generates three matching clips with ffmpeg and LAME, without a
Xing frame (`-write_xing 0`):
- `mono64.mp3`: 10 s, mono, 44.1 kHz, 64 kbps, a sweep with noise;
- `stereo128.mp3`: 120 s, stereo, 44.1 kHz, 128 kbps;
- `stereo22k.mp3`: 30 s, stereo, 22.05 kHz, 64 kbps. This is MPEG-2 (LSF), a different decoder path.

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

All decoders give the **same sample count** as the reference on all three clips, with no offset.
They agree to ±1 LSB (rounding):

| Decoder | mono64 | stereo128 | stereo22k |
|---|---|---|---|
| native mpg123, NEON | 121.8 dB | 122.5 dB | 123.6 dB |
| wasm mpg123 | 117.7 dB | 118.3 dB | 120.2 dB |
| native minimp3 | 116.9 dB | 117.2 dB | 118.5 dB |
| wasm minimp3 | 116.8 dB | 117.2 dB | 118.5 dB |

(PSNR against native generic mpg123; the max absolute difference is 1 in every case.)

A first run used clips with a LAME Xing frame. There, minimp3's frame API gave 1,152 samples (one
frame) more than mpg123: it decodes the Xing frame as silence, and mpg123 skips it. The retail
data has no Xing frame, so this does not matter for Tron. It matters only if new MP3s are added.

### Speed (times realtime, higher is faster; best of 5)

| Run | mpg123 mono64 | mpg123 stereo128 | mpg123 stereo22k | minimp3 mono64 | minimp3 stereo128 | minimp3 stereo22k |
|---|---|---|---|---|---|---|
| native, NEON | 4087 | 2441 | 4562 | — | — | — |
| native, generic C | 3145 | 1609 | 3444 | 3306 | 2252 | 4399 |
| wasm, Node | 2176 | 1234 | 2162 | 1580 | 1156 | 2210 |
| wasm, Chromium | 2181 | 1235 | 2386 | 1700 | 1166 | 2261 |
| wasm, Firefox | 2006 | 1225 | 2313 | 1672 | 1154 | 2004 |
| wasm, WebKit | 1672 | 1319 | 1769 | 1672 | 1412 | 2733 |

Firefox and WebKit time in 1 ms steps, so the short clips are noisy. Wasm mpg123 is about 1.3×
slower than native generic C and 2× slower than NEON. A 2-minute stereo track decodes in about
95 ms. All 77 MB of retail MP3 would decode in roughly 4 s of CPU in total [E].

### Size (`decode.c` + decoder, `-O3`)

| Build | Raw | gzip | xz |
|---|---|---|---|
| harness only | 20,988 | 10,521 | 9,392 |
| + mpg123 | 269,755 | 121,539 | 89,052 |
| + minimp3 | 53,522 | 27,832 | 23,284 |

The decoder alone is about 249 KB (111 KB gzip) for mpg123 and 33 KB (17 KB gzip) for minimp3.

## Recommendation

**Use mpg123 1.33.7, built from source with `--with-cpu=generic`.** It is a drop-in: `mpeg3_decode`
needs no change, and it is the same decoder as the Linux build, so its output has the same length
and the same handling of any Xing frame. Speed is more than enough. The extra 111 KB gzip is small next to the
engine.

Licence: the repository README describes the engine as a GPL release, and LGPL 2.1 code can be
linked into GPL code. The repository has no licence file, so confirm this before you publish.
Keep minimp3 (CC0) as the fallback if the licence becomes a problem. If you switch, use
`mp3dec_ex`, which reads the Xing frame instead of decoding it [R, not tested].
