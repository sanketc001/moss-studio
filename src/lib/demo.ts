import type { Provider } from './types';
import { blobToImage, canvasToBlob, makeCanvas } from './image';

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Offline stand-in so the hosted site is usable without a GPU: draws the reference
 * (or a gradient) with a prompt-derived grade and overlays layout boxes.
 * Lets you try every flow; swap to ComfyUI / fal.ai in Settings for real MOSS output.
 */
export const demoProvider: Provider = {
  id: 'demo',
  label: 'Demo (offline)',
  caps: { reference: true, layout: true, inpaint: true },
  async generate(r, signal) {
    await new Promise((res, rej) => {
      const t = setTimeout(res, 500 + Math.random() * 700);
      signal?.addEventListener('abort', () => {
        clearTimeout(t);
        rej(new DOMException('Aborted', 'AbortError'));
      });
    });
    const h = hash(r.prompt + r.seed);
    const hue = h % 360;
    const { c, ctx } = makeCanvas(r.width, r.height);

    if (r.reference) {
      const img = await blobToImage(r.reference);
      const s = Math.max(c.width / img.naturalWidth, c.height / img.naturalHeight);
      const w = img.naturalWidth * s;
      const hh = img.naturalHeight * s;
      ctx.filter = `hue-rotate(${(hue % 120) - 60}deg) saturate(${0.7 + ((h >> 8) % 80) / 100}) contrast(${0.95 + ((h >> 4) % 25) / 100}) sepia(${((h >> 12) % 30) / 100})`;
      ctx.drawImage(img, (c.width - w) / 2, (c.height - hh) / 2, w, hh);
      ctx.filter = 'none';
    } else {
      const g = ctx.createLinearGradient(0, 0, c.width, c.height);
      g.addColorStop(0, `hsl(${hue} 55% 35%)`);
      g.addColorStop(1, `hsl(${(hue + 70) % 360} 60% 15%)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, c.width, c.height);
    }

    const tint = ctx.createRadialGradient(c.width * 0.3, c.height * 0.2, 0, c.width / 2, c.height / 2, Math.max(c.width, c.height));
    tint.addColorStop(0, `hsla(${hue} 90% 70% / 0.18)`);
    tint.addColorStop(1, 'hsla(0 0% 0% / 0.25)');
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, c.width, c.height);

    const fs = Math.round(c.width / 40);
    ctx.font = `600 ${fs}px "Space Grotesk", sans-serif`;
    if (r.isLayout) {
      try {
        const l = JSON.parse(r.prompt);
        for (const it of l.items ?? []) {
          const [y0, x0, y1, x1] = it.bbox as number[];
          const X = x0 + c.width / 2;
          const Y = y0 + c.height / 2;
          ctx.strokeStyle = '#b8f15a';
          ctx.lineWidth = Math.max(2, c.width / 400);
          ctx.setLineDash([fs / 2, fs / 3]);
          ctx.strokeRect(X, Y, x1 - x0, y1 - y0);
          ctx.setLineDash([]);
          ctx.fillStyle = '#b8f15a';
          ctx.fillText(it.label === 'text' ? `“${it.text}”` : String(it.caption).slice(0, 40), X + fs / 2, Y + fs * 1.3);
        }
      } catch {
        /* not JSON */
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fillRect(0, c.height - fs * 2, c.width, fs * 2);
    ctx.fillStyle = '#fff';
    const label = r.isLayout ? 'layout' : r.prompt;
    ctx.fillText(`DEMO · ${label.slice(0, 70)}`, fs / 2, c.height - fs * 0.65);
    const base = r.mask && (r.init ?? r.reference);
    if (base && r.mask) {
      // mimic a masked generation: keep the photo, show the change only inside the mask
      const [photo, m] = await Promise.all([blobToImage(base), blobToImage(r.mask)]);
      const { c: mc, ctx: mctx } = makeCanvas(c.width, c.height);
      mctx.drawImage(m, 0, 0, c.width, c.height);
      const md = mctx.getImageData(0, 0, c.width, c.height);
      const layer = ctx.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < md.data.length; i += 4) layer.data[i + 3] = md.data[i];
      mctx.putImageData(layer, 0, 0);
      const s = Math.max(c.width / photo.naturalWidth, c.height / photo.naturalHeight);
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(photo, (c.width - photo.naturalWidth * s) / 2, (c.height - photo.naturalHeight * s) / 2, photo.naturalWidth * s, photo.naturalHeight * s);
      ctx.drawImage(mc, 0, 0);
    }
    return canvasToBlob(c);
  },
};
