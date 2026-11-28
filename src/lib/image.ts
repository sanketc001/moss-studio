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

/**
 * Soft inpainting mask at the output size: white inside each box, fading to black over
 * `feather` px just outside it, so the regenerated area blends into the kept photo.
 */
export function boxMask(boxes: { x: number; y: number; w: number; h: number }[], width: number, height: number, feather: number) {
  const { c, ctx } = makeCanvas(width, height);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  ctx.filter = `blur(${feather / 2}px)`;
  ctx.fillStyle = '#fff';
  for (const b of boxes) ctx.fillRect(b.x * width - feather / 2, b.y * height - feather / 2, b.w * width + feather, b.h * height + feather);
  return canvasToBlob(c);
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Bundled sample photo (generated with MOSS-Image) for each subject. */
export async function loadSample(subject: string): Promise<Blob> {
  const r = await fetch(`${import.meta.env.BASE_URL}samples/${subject}.jpg`);
  if (!r.ok) throw new Error('Sample image missing');
  return r.blob();
}
