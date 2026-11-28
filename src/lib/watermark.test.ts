import { describe, expect, it } from 'vitest';
import { detectWatermark, embedWatermark } from './watermark';
import { readTextChunks, writeTextChunks } from './png';

function image(w: number, h: number, f: (x: number, y: number) => [number, number, number]) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = f(x, y);
      px.set([r, g, b, 255], (y * w + x) * 4);
    }
  return px;
}

let s = 1;
const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

describe('watermark', () => {
  const W = 256, H = 192;
  const photo = () => image(W, H, (x, y) => [128 + 60 * Math.sin(x / 13), 100 + y / 3, 90 + 40 * Math.cos((x + y) / 21) + rnd() * 30]);

  it('round-trips an id', () => {
    const px = photo();
    embedWatermark(px, W, H, 0xdeadbeef);
    expect(detectWatermark(px, W, H)?.id).toBe(0xdeadbeef);
  });

  it('is imperceptible (PSNR > 40 dB)', () => {
    const a = photo();
    s = 1;
    const ref = photo();
    s = 1;
    const b = photo();
    embedWatermark(b, W, H, 42);
    let se = 0;
    for (let i = 0; i < b.length; i += 4) for (let c = 0; c < 3; c++) se += (b[i + c] - ref[i + c]) ** 2;
    const psnr = 10 * Math.log10(255 ** 2 / (se / (W * H * 3)));
    expect(psnr).toBeGreaterThan(40);
    expect(a.length).toBe(b.length);
  });

  it('survives noise', () => {
    const px = photo();
    embedWatermark(px, W, H, 123456);
    for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) px[i + c] += (rnd() - 0.5) * 8;
    expect(detectWatermark(px, W, H)?.id).toBe(123456);
  });

  it('survives mostly-white product backgrounds', () => {
    const px = image(W, H, (x, y) => ((x - 128) ** 2 + (y - 96) ** 2 < 50 ** 2 ? [40 + x / 4, 120, 60 + y / 3] : [255, 255, 255]));
    embedWatermark(px, W, H, 777);
    expect(detectWatermark(px, W, H)?.id).toBe(777);
  });

  it('finds nothing in unmarked images', () => {
    expect(detectWatermark(photo(), W, H)).toBeNull();
    expect(detectWatermark(image(W, H, () => [255, 255, 255]), W, H)).toBeNull();
    expect(detectWatermark(image(W, H, () => [0, 0, 0]), W, H)).toBeNull();
  });
});

describe('png text chunks', () => {
  // 1×1 PNG
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

  it('writes and reads tEXt + iTXt, replacing duplicates', () => {
    const a = writeTextChunks(png, [{ key: 'Software', value: 'MOSS Studio' }, { key: 'moss', value: '{"t":"héllo ✓"}' }]);
    const b = writeTextChunks(a, [{ key: 'moss', value: 'v2' }]);
    expect(readTextChunks(a)).toEqual({ Software: 'MOSS Studio', moss: '{"t":"héllo ✓"}' });
    expect(readTextChunks(b)).toEqual({ Software: 'MOSS Studio', moss: 'v2' });
  });
});
