/**
 * Invisible watermark: a 64-bit payload (magic + 32-bit id + CRC) spread over every 8×8 block
 * of the luminance channel with quantization index modulation on two mid-frequency DCT
 * coefficients. Each bit is repeated hundreds of times and soft-voted, so it survives PNG
 * round-trips, mild noise and moderate JPEG re-compression (same resolution, no crop/resize).
 * Changes are ±~3 levels at most (PSNR ≈ 46 dB) — not visible.
 */

const N = 8;
const STEP = 24;
const BITS = 64;
const MAGIC = 0x4d53; // "MS"
const COEFS: [number, number][] = [
  [2, 3],
  [3, 2],
];

const BASIS = COEFS.map(([u, v]) => {
  const a = (k: number) => (k === 0 ? Math.SQRT1_2 : 1) * 0.5;
  const b = new Float64Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++)
      b[y * N + x] = a(u) * a(v) * Math.cos(((2 * x + 1) * u * Math.PI) / 16) * Math.cos(((2 * y + 1) * v * Math.PI) / 16);
  return b;
});

// fixed key stream so blank / unmarked images don't decode to a valid payload
const KEY = (() => {
  const k = new Uint8Array(BITS);
  let s = 0x9e3779b9;
  for (let i = 0; i < BITS; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    k[i] = (s >>> 7) & 1;
  }
  return k;
})();

const slotBit = (slot: number) => (Math.imul(slot, 0x9e3779b1) >>> 0) % BITS;

function crc16(id: number) {
  let c = 0xffff;
  for (let i = 0; i < 4; i++) {
    c ^= ((id >>> (24 - i * 8)) & 0xff) << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c;
}

function payload(id: number): Uint8Array {
  const bits = new Uint8Array(BITS);
  const put = (v: number, n: number, at: number) => {
    for (let i = 0; i < n; i++) bits[at + i] = (v >>> (n - 1 - i)) & 1;
  };
  put(MAGIC, 16, 0);
  put(id >>> 0, 32, 16);
  put(crc16(id >>> 0), 16, 48);
  return bits.map((b, i) => b ^ KEY[i]);
}

type Pixels = Uint8ClampedArray | Uint8Array;

function luma(px: Pixels, w: number, bx: number, by: number, out: Float64Array) {
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = ((by + y) * w + bx + x) * 4;
      out[y * N + x] = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    }
}

const dot = (a: Float64Array, b: Float64Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/** Embed `id` (uint32) in RGBA pixels in place. */
export function embedWatermark(px: Uint8ClampedArray, w: number, h: number, id: number) {
  // Uint8ClampedArray rounds + clamps on assignment, which the embedding relies on
  const bits = payload(id);
  const Y = new Float64Array(N * N);
  const delta = new Float64Array(N * N);
  let slot = 0;
  for (let by = 0; by + N <= h; by += N)
    for (let bx = 0; bx + N <= w; bx += N) {
      luma(px, w, bx, by, Y);
      delta.fill(0);
      for (let j = 0; j < COEFS.length; j++, slot++) {
        const bit = bits[slotBit(slot)];
        const c = dot(Y, BASIS[j]);
        const off = (bit * STEP) / 2;
        const target = Math.round((c - off) / STEP) * STEP + off;
        const d = target - c;
        for (let i = 0; i < N * N; i++) delta[i] += d * BASIS[j][i];
      }
      // shift the block (DC only, orthogonal to the marked coefficients) so nothing clips —
      // otherwise pure white / black areas would silently drop the mark
      let hi = 0, lo = 0;
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const i = ((by + y) * w + bx + x) * 4;
          const d = delta[y * N + x];
          hi = Math.max(hi, Math.max(px[i], px[i + 1], px[i + 2]) + d - 255);
          lo = Math.min(lo, Math.min(px[i], px[i + 1], px[i + 2]) + d);
        }
      const shift = hi > 0 ? -Math.ceil(hi) : lo < 0 ? Math.ceil(-lo) : 0;
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const i = ((by + y) * w + bx + x) * 4;
          const d = delta[y * N + x] + shift;
          px[i] = px[i] + d;
          px[i + 1] = px[i + 1] + d;
          px[i + 2] = px[i + 2] + d;
        }
    }
}

/** Returns the embedded id, or null when no valid watermark is found. */
export function detectWatermark(px: Pixels, w: number, h: number): { id: number; confidence: number } | null {
  const votes = new Float64Array(BITS);
  const Y = new Float64Array(N * N);
  let slot = 0;
  for (let by = 0; by + N <= h; by += N)
    for (let bx = 0; bx + N <= w; bx += N) {
      luma(px, w, bx, by, Y);
      for (let j = 0; j < COEFS.length; j++, slot++) {
        const c = dot(Y, BASIS[j]);
        const r = ((c % STEP) + STEP) % STEP;
        const d0 = Math.min(r, STEP - r);
        const d1 = Math.abs(r - STEP / 2);
        votes[slotBit(slot)] += d0 - d1; // >0 → closer to the "1" lattice
      }
    }
  if (slot < BITS * 4) return null;
  const bits = Array.from(votes, (v, i) => (v > 0 ? 1 : 0) ^ KEY[i]);
  const read = (at: number, n: number) => bits.slice(at, at + n).reduce((a, b) => ((a << 1) | b) >>> 0, 0);
  if (read(0, 16) !== MAGIC) return null;
  const id = read(16, 32);
  if (read(48, 16) !== crc16(id)) return null;
  const per = slot / BITS;
  const confidence = Math.min(1, votes.reduce((s, v) => s + Math.abs(v), 0) / BITS / per / (STEP / 4));
  return { id, confidence };
}
