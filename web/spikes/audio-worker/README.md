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

## Results (`results.json`, 6 s per scenario, 19 effects; 12 in the block scenarios)

Effect latency median / p95 in ms, and music dropout in ms:

| Scenario | Chromium | Firefox | WebKit |
|---|---|---|---|
| A steady | <2.9 / <2.9, no dropout | <2.9 / <2.9, none | <2.9 / 2.9, none |
| B steady, ring 1024 (23 ms) | 5.8 / 14.5, **6 ms dropout** | 5.8 / 23.2, none | 5.8 / 8.7, none |
| B steady, ring 2048 (46 ms) | 26 / 38, none | 29 / 46, none | 29 / 32, none |
| B steady, ring 4096 (93 ms) | 73 / 84, none | 73 / 76, none | 76 / 81, none |
| A, Worker blocked 2 s (level load) | <2.9, **no dropout**: music goes on | same | same |
| B, Worker blocked 2 s, ring 2048 | 35 / 38, **1969 ms dropout** | 29 / 46, **1972 ms** | 29 / 32, **1969 ms** |
| A, page main thread busy 100 ms every 300 ms | **78 / 81** | **76 / 99** | **84 / 102** |
| B, same page jank | 26 / 38, none | 29 / 46, none | 29 / 32, none |
| A, 60 ms engine hitch every 1 s | <2.9, none | <2.9, none | <2.9, none |
| B, 60 ms hitch, ring 2048 | 26 / 38, **10 glitches, 65 ms dropout** | 29 / 58, **10 glitches, 48 ms** | 29 / 32, **8 glitches, 60 ms** |
| B, 60 ms hitch, ring 4096 | 73 / 84, none | 76 / 93, none | 76 / 78, none |
| A / B, busy frames (3–9 ms of work) | A <2.9 / ≤17; B like steady | | |

A had no music glitch in any scenario on any engine. The behaviour is the same on all three engines.

## What it means

- **Recommend design A (commands to the page).**
  - Its latency is below one render quantum while the page is idle.
  - Sounds that already play continue through Worker blocks. Level loads in this engine are synchronous and take seconds, which is the decisive case.
  - Web Audio does the resampling, the 3D panning (`PannerNode`), the gain and the looping off the engine thread. The engine API (buffers and sources, no queue) maps one to one onto it.
- **A's weak point is main-thread jank.** Every command waits for the page's event loop: 100 ms of jank gave 75–100 ms of latency. With the engine in a Worker, the page does little more than forward input and present frames, so jank stays rare. Keep the page thin.
- **Design B starves whenever the engine stops mixing.** A 2 s load gives 2 s of silence, and a 60 ms hitch glitches a 46 ms ring. A 93 ms ring survives the hitch, but costs about 75 ms of latency for every sound. B would need a mixer outside the engine thread (wasm pthreads), which the plan avoids. B is not affected by page jank.
- **Implementation notes for A:**
  - Send PCM once with `alBufferData`, as a transfer.
  - Keep source state (`AL_SOURCE_STATE`, the end of non-looping sounds) in a SAB that the page writes from `onended`. A blocked Worker never receives messages.
  - Batch the commands of one frame into one `postMessage`.
  - Emscripten's own OpenAL needs the page's `AudioContext`, so a small custom `AL`/`ALC` shim in the Worker is the likely route. Its back end is the command stream.

## Not proven headless

- Real device latency and glitches under real audio hardware, and the autoplay unlock with a real gesture (the test uses the autoplay flag or pref and a Playwright click).
- Perceived quality of `PannerNode` versus the original DirectSound 3D / OpenAL panning.
