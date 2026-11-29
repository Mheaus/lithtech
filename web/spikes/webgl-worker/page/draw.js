// WebGL 2 renderer shared by the Worker and the page fallback.
// Left half: an 8x8 DXT1 texture. Right half: an 8x8 DXT5 texture blended over black.
// Top strip: the frame number in the red channel, so a screenshot tells which frame is shown.

const rgb565 = (r, g, b) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
const expand565 = (c) => [((c >> 11) & 31) * 255 / 31, ((c >> 5) & 63) * 255 / 63, (c & 31) * 255 / 31];

// DXT1 blocks (c0 > c1, 4-colour mode). Index k for all 16 texels of a block.
const DXT1_BLOCKS = [
  { c0: rgb565(255, 0, 0), c1: rgb565(0, 0, 255), idx: 0 },   // c0: red
  { c0: rgb565(255, 0, 0), c1: rgb565(0, 0, 255), idx: 1 },   // c1: blue
  { c0: rgb565(255, 255, 0), c1: rgb565(0, 0, 0), idx: 2 },   // 2/3 c0 + 1/3 c1
  { c0: rgb565(0, 255, 0), c1: rgb565(0, 0, 0), idx: 3 },     // 1/3 c0 + 2/3 c1
];
// DXT5 blocks: white colour, alpha a0 = 255, a1 = 0 (8-alpha mode). Alpha index k for all texels.
const DXT5_ALPHA_IDX = [0, 1, 2, 4];

function dxt1Block({ c0, c1, idx }) {
  const b = new Uint8Array(8), v = new DataView(b.buffer);
  v.setUint16(0, c0, true); v.setUint16(2, c1, true);
  v.setUint32(4, [0, 0x55555555, 0xaaaaaaaa, 0xffffffff][idx], true);
  return b;
}
function dxt5Block(aIdx) {
  const b = new Uint8Array(16);
  b[0] = 255; b[1] = 0;
  let bits = 0n;
  for (let i = 0; i < 16; i++) bits |= BigInt(aIdx) << BigInt(3 * i);
  for (let i = 0; i < 6; i++) b[2 + i] = Number((bits >> BigInt(8 * i)) & 0xffn);
  b.set(dxt1Block({ c0: rgb565(255, 255, 255), c1: 0, idx: 0 }), 8);
  return b;
}
const concat = (arrs) => { const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0)); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; } return out; };

// Expected colour of each quadrant (block order: top-left, top-right, bottom-left, bottom-right).
export function expected() {
  const dxt1 = DXT1_BLOCKS.map(({ c0, c1, idx }) => {
    const a = expand565(c0), b = expand565(c1);
    return a.map((x, i) => Math.round([x, b[i], (2 * x + b[i]) / 3, (x + 2 * b[i]) / 3][idx]));
  });
  const alpha = DXT5_ALPHA_IDX.map((k) => Math.round([255, 0, (6 * 255) / 7, (4 * 255) / 7][[0, 1, 2, 4].indexOf(k)]));
  return { dxt1, dxt5: alpha.map((a) => [a, a, a]) };
}

const VS = `#version 300 es
in vec2 p; uniform vec4 rect; out vec2 uv;
void main() { uv = p; gl_Position = vec4(mix(rect.xy, rect.zw, p), 0.0, 1.0); }`;
const FS = `#version 300 es
precision mediump float; uniform sampler2D t; in vec2 uv; out vec4 o;
void main() { o = texture(t, vec2(uv.x, 1.0 - uv.y)); }`;

export function createRenderer(gl) {
  const s3tc = gl.getExtension('WEBGL_compressed_texture_s3tc');
  const info = { s3tc: !!s3tc, renderer: gl.getParameter(gl.RENDERER), version: gl.getParameter(gl.VERSION) };
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog); gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const rect = gl.getUniformLocation(prog, 'rect');

  const tex = (format, data) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.compressedTexImage2D(gl.TEXTURE_2D, 0, format, 8, 8, 0, data);
    return t;
  };
  let t1 = null, t5 = null;
  if (s3tc) {
    t1 = tex(s3tc.COMPRESSED_RGB_S3TC_DXT1_EXT, concat(DXT1_BLOCKS.map(dxt1Block)));
    t5 = tex(s3tc.COMPRESSED_RGBA_S3TC_DXT5_EXT, concat(DXT5_ALPHA_IDX.map(dxt5Block)));
  }
  info.uploadError = gl.getError();

  function frame(n) {
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, h - 8, w, 8);
    gl.clearColor((n % 256) / 255, 0, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
    if (t1) {
      gl.bindTexture(gl.TEXTURE_2D, t1); gl.uniform4f(rect, -1, -1, 0, 0.875); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindTexture(gl.TEXTURE_2D, t5); gl.uniform4f(rect, 0, -1, 1, 0.875); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  // Reads the centre of each quadrant of both textures from the drawing buffer.
  function probe() {
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, texH = h * 0.9375;
    const px = new Uint8Array(4);
    const at = (x, y) => { gl.readPixels(Math.floor(x), Math.floor(y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return [px[0], px[1], px[2]]; };
    const quads = (x0) => [[0.25, 0.75], [0.75, 0.75], [0.25, 0.25], [0.75, 0.25]].map(([u, v]) => at(x0 + u * w / 2, v * texH));
    return { dxt1: quads(0), dxt5: quads(w / 2) };
  }
  return { info, frame, probe };
}

// Screen-space version of probe(), for a screenshot of the canvas (y from the top).
export function probePoints(w, h) {
  const texH = h * 0.9375;
  const pts = (x0) => [[0.25, 0.75], [0.75, 0.75], [0.25, 0.25], [0.75, 0.25]].map(([u, v]) => [Math.floor(x0 + u * w / 2), Math.floor(h - v * texH)]);
  return { dxt1: pts(0), dxt5: pts(w / 2), strip: [Math.floor(w / 2), 3] };
}
