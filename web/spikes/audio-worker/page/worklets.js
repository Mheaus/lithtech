// Ring layout shared with the Worker (Int32 header in its own SAB):
//   hdr[0] frames written, hdr[1] frames read, hdr[2] underrun frames, hdr[3] 1 after the Worker stops.
// Data: interleaved stereo Float32, CAPACITY frames.
const CAPACITY = 16384;

class RingPlayer extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    this.hdr = new Int32Array(processorOptions.hdr);
    this.data = new Float32Array(processorOptions.data);
  }
  process(_, [out]) {
    const n = out[0].length;
    const w = Atomics.load(this.hdr, 0);
    let r = Atomics.load(this.hdr, 1);
    for (let i = 0; i < n; i++) {
      if (r < w) {
        const o = (r % CAPACITY) * 2;
        out[0][i] = this.data[o]; out[1][i] = this.data[o + 1]; r++;
      } else { out[0][i] = 0; out[1][i] = 0; if (w > 0 && !Atomics.load(this.hdr, 3)) Atomics.add(this.hdr, 2, 1); }
    }
    Atomics.store(this.hdr, 1, r);
    return true;
  }
}

// Measures the graph output. Input 0: music, a continuous sine. Input 1: sound effects.
// issue[0]: sequence number of the last effect that the Worker started. issue[1]: 1 after the Worker stops.
// issue[2]: 1 after the Worker stops the music.
class Tap extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    this.issue = new Int32Array(processorOptions.issue);
    this.k = 2 * Math.cos((2 * Math.PI * processorOptions.musicHz) / sampleRate);
    this.p1 = 0; this.p2 = 0; this.musicSeen = false;
    this.lastSeq = 0; this.issueFrames = {}; this.onsets = [];
    this.stopIssued = null; this.musicSilentAt = null;
    this.silent = 1e9; this.glitches = []; this.lastGlitch = -1e9; this.zeroRun = 0; this.dropoutFrames = 0;
    this.port.onmessage = () => this.port.postMessage({
      issueFrames: this.issueFrames, onsets: this.onsets, glitches: this.glitches.length,
      glitchFrames: this.glitches.slice(0, 50), dropoutFrames: this.dropoutFrames, endFrame: currentFrame,
      stopIssued: this.stopIssued, musicSilentAt: this.musicSilentAt,
    });
  }
  process([music, fx]) {
    if (Atomics.load(this.issue, 1)) return true;
    const seq = Atomics.load(this.issue, 0);
    if (seq !== this.lastSeq) { this.issueFrames[seq] = currentFrame; this.lastSeq = seq; }
    const n = 128;
    if (this.stopIssued === null && Atomics.load(this.issue, 2)) this.stopIssued = currentFrame;
    if (this.stopIssued !== null) {
      // After a stop, only look for the first silent sample of the music.
      if (this.musicSilentAt === null) {
        const m = music[0];
        if (!m) this.musicSilentAt = currentFrame;
        else for (let i = 0; i < n; i++) if (Math.abs(m[i]) < 1e-6 && Math.abs(m[Math.min(i + 1, n - 1)]) < 1e-6) { this.musicSilentAt = currentFrame + i; break; }
      }
    }
    const m = this.stopIssued === null ? music[0] : null;
    if (m) for (let i = 0; i < n; i++) {
      const s = m[i];
      if (Math.abs(s) > 1e-4) this.musicSeen = true;
      if (this.musicSeen) {
        // A pure sine follows s[n] = k*s[n-1] - s[n-2]; a jump means a glitch.
        if (Math.abs(s - (this.k * this.p1 - this.p2)) > 0.02 && currentFrame + i - this.lastGlitch > 256) {
          this.glitches.push(currentFrame + i); this.lastGlitch = currentFrame + i;
        }
        if (Math.abs(s) < 1e-6) { if (++this.zeroRun > 64) this.dropoutFrames++; } else this.zeroRun = 0;
      }
      this.p2 = this.p1; this.p1 = s;
    }
    // An input with no active source has no channels: count it as silence.
    if (!fx[0]) this.silent += n;
    else for (let i = 0; i < n; i++) {
      let v = 0; for (const ch of fx) v = Math.max(v, Math.abs(ch[i]));
      if (v > 0.05) { if (this.silent > 2000) this.onsets.push(currentFrame + i); this.silent = 0; } else this.silent++;
    }
    return true;
  }
}
registerProcessor('ring-player', RingPlayer);
registerProcessor('tap', Tap);
