# Spike (d): sound from a Worker

## Question

The engine plays sound through OpenAL, with buffers and sources only: no queue, no EFX. Every sound is decoded whole into one buffer. If the engine runs in a Worker, which design is better?

- **A, commands.** The Worker sends OpenAL-like commands (buffer data, play, gain, position) to the page, and the page plays them with Web Audio.
- **B, ring.** The Worker mixes PCM into a SharedArrayBuffer ring, and an `AudioWorklet` plays the ring.

## How to run

```
web/spikes/audio-worker/run.sh
```

Both prototypes are plain JavaScript; they do not use Emscripten's `-lopenal`. Design A is what a small OpenAL shim in the Worker would do.

The Worker plays the role of the engine, in the same blocking loop at 60 Hz with `Atomics.wait` pacing:
- it plays a looped 440 Hz music buffer;
- it plays a 50 ms effect every 300 ms, with a 3D position.

In A, the page builds `AudioBufferSourceNode` → `GainNode` → `PannerNode`, and writes the source state (playing or stopped) into a SAB, so a blocked Worker can still read it. In B, the Worker mixes and tops the ring up to a target fill once per frame.

A capture worklet (`tap` in `page/worklets.js`) measures the real-time graph (not an `OfflineAudioContext`) in the same way for both designs:
- **Latency.** The Worker writes the effect sequence number into a SAB just before it plays the effect. The tap stores the audio frame at which it sees the new number, and the frame of the first effect sample. The difference is the latency in audio frames, at a resolution of one render quantum (128 frames, 2.9 ms). A "0" means less than 2.9 ms.
- **Glitches.** The music is a pure sine. Any sample that leaves the recurrence `s[n] = 2cos(w)·s[n-1] − s[n-2]` counts as a glitch. Runs of more than 64 zero samples count as dropout.

Device latency (`outputLatency`) comes on top of these numbers. In the container it is 32–42 ms:
- Chromium uses its fake output;
- Firefox uses PulseAudio with a null sink;
- WebKit uses its own output.

There is no real sound device.

Versions: Playwright 1.65.1 (2026-11-13), Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2 (the Linux build stands in for Safari), PulseAudio 16.1 (noble-updates, 2025-01-07). All engines ran at 44.1 kHz.

## Results (`results.json`, generated with `python3 table.py`)

Each scenario runs 6 s and plays 19 effects (12 in the block scenarios). Each cell gives the effect latency, median / p95 in ms, then the music result:
- "clean" means no glitch and no dropout;
- "stop" is the time from `stop` to the first silent music sample;
- "state" is the `AL_SOURCE_STATE` of a 500 ms sound, as the Worker reads it at the start and at the end of a 2 s block (1 = playing, 2 = stopped).

| Scenario | chromium 159.0.8154.6 | firefox 159.0 | webkit 27.2 |
|---|---|---|---|
| A steady | <2.9 / <2.9, clean | <2.9 / <2.9, clean | <2.9 / 2.9, clean |
| A stop music at 3 s | <2.9 / 5.8, clean, stop <2.9 | <2.9 / 20.3, clean, stop <2.9 | <2.9 / 2.9, clean, stop <2.9 |
| B stop music at 3 s, ring 2048 | 29 / 37.8, clean, stop 26.1 | 29 / 46.5, clean, stop 29 | 29 / 32, clean, stop 29 |
| B steady, ring 2048 | 26.1 / 37.8, clean | 29 / 46.5, clean | 29 / 32, clean |
| B steady, ring 1024 | 2.9 / 14.5, clean | 2.9 / 23.2, **2 glitches, 2.9 ms dropout** | 5.8 / 8.7, clean |
| B steady, ring 4096 | 72.6 / 84.2, clean | 75.5 / 92.9, clean | 75.5 / 78.4, clean |
| A worker blocked 2 s | <2.9 / <2.9, clean, state [1, 2] | <2.9 / <2.9, clean, state [1, 2] | <2.9 / 2.9, clean, state [1, 2] |
| B worker blocked 2 s | 34.9 / 336.7, **2 glitches, 1951.9 ms dropout**, state [1, 1] | 29 / 330.9, **2 glitches, 1946.1 ms dropout**, state [1, 1] | 29 / 336.7, **2 glitches, 1954.8 ms dropout**, state [1, 1] |
| A page jank 100 ms / 300 ms | 90 / 90, clean | 75.5 / 95.8, clean | 78.4 / 101.6, clean |
| B page jank 100 ms / 300 ms | 26.1 / 37.8, clean | 26.1 / 46.5, clean | 29 / 32, clean |
| A busy frames (3-9 ms work) | <2.9 / 11.7, clean | <2.9 / <2.9, clean | <2.9 / 2.9, clean |
| B busy frames, ring 2048 | 26.1 / 34.9, clean | 26.1 / 46.5, clean | 29 / 32, **2 glitches, 4.4 ms dropout** |
| A 60 ms hitch every 1 s | <2.9 / 11.6, clean | <2.9 / <2.9, clean | <2.9 / 2.9, clean |
| B 60 ms hitch every 1 s, ring 2048 | 26.1 / 37.8, **10 glitches, 62.4 ms dropout** | 26.1 / 75.5, **8 glitches, 55.1 ms dropout** | 29 / 32, **10 glitches, 62.4 ms dropout** |
| B 60 ms hitch every 1 s, ring 4096 | 72.6 / 84.2, clean | 75.5 / 92.9, clean | 75.5 / 78.4, clean |

How to read the table:
- **Resolution.** "<2.9" means below the measurement resolution. The tap sees the Worker's marker once per render quantum (128 frames, 2.9 ms), and the browser runs the graph in device callbacks that can be larger (Chromium reports `baseLatency` 10 ms here). Design A is "below resolution", not "below 2.9 ms".
- **Block scenarios.** The effect latency p95 of about 330 ms in "B worker blocked" is a measurement artefact: the onset detector matched the 500 ms test sound. The dropout figures are real.
- **Runs differ a little.** A few B rows show small glitches in one run and none in the next (ring 1024, busy frames).

Design A had no music glitch in any scenario on any engine. The command stream sends one message per engine frame (377–494 commands per run, with gain and position updates every frame). The PCM goes to the page once per buffer, as a transfer.

## What it means

- **Recommend design A (commands to the page).**
  - Its latency is below the measurement resolution while the page is idle. Its `stop` is also below resolution, against 26–29 ms for B with a 2048-frame ring.
  - Sounds that already play continue through Worker blocks. Level loads in this engine are synchronous and take seconds, which is the decisive case.
  - Web Audio does the resampling, the 3D panning (`PannerNode`), the gain and the looping off the engine thread. The engine API (buffers and sources, no queue) maps one to one onto it.
- **A's weak point is main-thread jank.** Every command waits for the page's event loop: 100 ms of jank gave 75–100 ms of latency. With the engine in a Worker, the page does little more than forward input and present frames, so jank stays rare. Keep the page thin.
- **Design B starves whenever the engine stops mixing.** A 2 s load gives 2 s of silence, and a 60 ms hitch glitches a 46 ms ring. A 93 ms ring survives the hitch, but costs about 75 ms of latency for every sound. B would need a mixer outside the engine thread (wasm pthreads), which the plan avoids. B is not affected by page jank.
- **Implementation notes for A:**
  - Send PCM once with `alBufferData`, as a transfer.
  - Keep source state (`AL_SOURCE_STATE`, the end of non-looping sounds) in a SAB that the page writes from `onended`. A blocked Worker never receives messages. The spike proves this: in A, the Worker read "playing" then "stopped" across a 2 s block. In B the state stays "playing", because the mixer is blocked too.
  - Batch the commands of one frame into one `postMessage`.
  - Emscripten's own OpenAL needs the page's `AudioContext`, so a small custom `AL`/`ALC` shim in the Worker is the likely route. Its back end is the command stream.

## Not proven headless

- Real device latency and glitches under real audio hardware, and the autoplay unlock with a real gesture (the test uses the autoplay flag or pref and a Playwright click).
- Perceived quality of `PannerNode` versus the original DirectSound 3D / OpenAL panning.
