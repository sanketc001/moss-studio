export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
}

export async function blobToImage(blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    return await loadImage(url);
  } finally {
    // image is decoded once loaded; safe to revoke
    URL.revokeObjectURL(url);
  }
}

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/png', q?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))), type, q),
  );
}

export function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return { c, ctx };
}

/** Downscale very large uploads so references stay light (MOSS Edit uses ~512px anyway). */
export async function normalizePhoto(file: Blob, maxEdge = 2048): Promise<{ blob: Blob; width: number; height: number }> {
  const img = await blobToImage(file);
  const s = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
  const { c, ctx } = makeCanvas(img.naturalWidth * s, img.naturalHeight * s);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return { blob: await canvasToBlob(c), width: c.width, height: c.height };
}

export async function cropToBlob(img: CanvasImageSource, r: Rect): Promise<Blob> {
  const { c, ctx } = makeCanvas(r.w, r.h);
  ctx.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  return canvasToBlob(c);
}

/** Expand a rect by pad fraction of its size, clamped to the image bounds. */
export function padRect(r: Rect, pad: number, W: number, H: number): Rect {
  const px = r.w * pad;
  const py = r.h * pad;
  const x = Math.max(0, Math.floor(r.x - px));
  const y = Math.max(0, Math.floor(r.y - py));
  const x1 = Math.min(W, Math.ceil(r.x + r.w + px));
  const y1 = Math.min(H, Math.ceil(r.y + r.h + py));
  return { x, y, w: x1 - x, h: y1 - y };
}

/**
 * Paste `patch` (generated for the padded `outer` crop) over `dest`, keeping only the
 * `inner` box with a soft edge so it blends into the untouched photo.
 */
export function featherComposite(dest: HTMLCanvasElement, patch: CanvasImageSource, outer: Rect, inner: Rect, feather: number) {
  const { c: layer, ctx: lctx } = makeCanvas(outer.w, outer.h);
  lctx.drawImage(patch, 0, 0, layer.width, layer.height);
  matchTone(lctx, dest.getContext('2d')!, outer, inner);
  const f = Math.max(1, feather);
  const { c: mask, ctx: mctx } = makeCanvas(outer.w, outer.h);
  mctx.filter = `blur(${f / 2}px)`;
  mctx.fillStyle = '#fff';
  mctx.fillRect(inner.x - outer.x, inner.y - outer.y, inner.w, inner.h);
  lctx.globalCompositeOperation = 'destination-in';
  lctx.drawImage(mask, 0, 0);
  dest.getContext('2d')!.drawImage(layer, outer.x, outer.y);
}

/**
 * Edit models often re-render the background in a slightly different tone. Shift the
 * patch's per-channel mean so the context ring (outer minus inner) matches the photo.
 */
function matchTone(patch: CanvasRenderingContext2D, dest: CanvasRenderingContext2D, outer: Rect, inner: Rect) {
  const w = patch.canvas.width;
  const h = patch.canvas.height;
  const gen = patch.getImageData(0, 0, w, h);
  const orig = dest.getImageData(outer.x, outer.y, w, h).data;
  const ix0 = inner.x - outer.x, iy0 = inner.y - outer.y, ix1 = ix0 + inner.w, iy1 = iy0 + inner.h;
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (x >= ix0 && x < ix1 && y >= iy0 && y < iy1) continue;
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) sum[c] += orig[i + c] - gen.data[i + c];
      n++;
    }
  }
  if (n < 64) return; // box fills the crop: nothing to match against
  const d = sum.map((s) => s / n);
  const px = gen.data;
  for (let i = 0; i < px.length; i += 4) {
    px[i] += d[0];
    px[i + 1] += d[1];
    px[i + 2] += d[2];
  }
  patch.putImageData(gen, 0, 0);
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** A procedurally drawn product shot (perfume bottle) so the demo works without uploads. */
export async function makeSample(): Promise<Blob> {
  const W = 1024, H = 1024;
  const { c, ctx } = makeCanvas(W, H);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#e9e4dc');
  bg.addColorStop(1, '#cfc6b8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // table
  ctx.fillStyle = '#b9ad9a';
  ctx.fillRect(0, H * 0.72, W, H * 0.28);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.18)';
  ctx.beginPath();
  ctx.ellipse(W / 2, H * 0.74, 210, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  // bottle body
  const glass = ctx.createLinearGradient(W / 2 - 180, 0, W / 2 + 180, 0);
  glass.addColorStop(0, '#2f6b52');
  glass.addColorStop(0.35, '#6fc79c');
  glass.addColorStop(0.55, '#3e8d68');
  glass.addColorStop(1, '#1d4434');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.roundRect(W / 2 - 180, H * 0.36, 360, H * 0.38, 40);
  ctx.fill();
  // neck + cap
  ctx.fillStyle = '#2f6b52';
  ctx.fillRect(W / 2 - 50, H * 0.3, 100, H * 0.07);
  const cap = ctx.createLinearGradient(W / 2 - 80, 0, W / 2 + 80, 0);
  cap.addColorStop(0, '#8a6a2e');
  cap.addColorStop(0.5, '#f0d48a');
  cap.addColorStop(1, '#7a5a22');
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.roundRect(W / 2 - 80, H * 0.19, 160, H * 0.12, 14);
  ctx.fill();
  // label
  ctx.fillStyle = '#f6f1e7';
  ctx.fillRect(W / 2 - 120, H * 0.47, 240, 150);
  ctx.fillStyle = '#1d2a24';
  ctx.textAlign = 'center';
  ctx.font = '700 64px "Space Grotesk", sans-serif';
  ctx.fillText('MOSS', W / 2, H * 0.47 + 80);
  ctx.font = '500 22px "Space Grotesk", sans-serif';
  ctx.fillText('EAU DE PARFUM', W / 2, H * 0.47 + 120);
  // highlight
  ctx.fillStyle = 'rgba(255,255,255,.25)';
  ctx.fillRect(W / 2 - 150, H * 0.39, 18, H * 0.3);
  return canvasToBlob(c);
}
