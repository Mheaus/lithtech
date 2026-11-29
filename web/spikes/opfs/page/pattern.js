// Shared by the generator (Node) and the Workers. Sizes are multiples of 4.
const MB = 1 << 20;
const SIZES = [
  ['big0.rez', 1400 * MB], ['mid1.rez', 620 * MB], ['mid2.rez', 520 * MB],
  ['snd3.rez', 300 * MB], ['p4.rez', 110 * MB], ['p5.rez', 60 * MB],
  ['dll6.rez', 8 * MB], ['p7.rez', 1 * MB], ['eng8.rez', 128 * 1024],
];
function pattern(f, i) { return (Math.imul(i, 2654435761) ^ Math.imul(f + 1, 40503)) >>> 0; }
function check(f, byteOff, u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const last = u8.byteLength - 4;
  return v.getUint32(0, true) === pattern(f, byteOff / 4) &&
    v.getUint32(last, true) === pattern(f, (byteOff + last) / 4);
}
export { SIZES, pattern, check };
