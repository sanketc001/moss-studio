import type { Box, BoxLabel } from './types';

export type BBox = [number, number, number, number];

export interface LayoutItem {
  label: BoxLabel;
  caption: string;
  text?: string;
  bbox: BBox;
}

/** MOSS-Image layout prompt (bbox_coord_space abs_centralized, bbox_format yxyx). */
export interface Layout {
  summary: { caption: string; meta?: string[] };
  items: LayoutItem[];
  bbox_coord_space: 'abs_centralized';
  bbox_format: 'yxyx';
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
// Matches ComfyUI's MOSSImageLayoutPrompt rounding (round to 9 dp before floor/ceil).
const r9 = (v: number) => Math.round(v * 1e9) / 1e9;

/**
 * Normalized top-left box -> MOSS bbox: absolute pixels, origin at canvas centre,
 * order [y_min, x_min, y_max, x_max].
 */
export function toBBox(b: Pick<Box, 'x' | 'y' | 'w' | 'h'>, width: number, height: number): BBox {
  const hw = Math.floor(width / 2);
  const hh = Math.floor(height / 2);
  const x0 = clamp01(b.x);
  const y0 = clamp01(b.y);
  const x1 = clamp01(b.x + b.w);
  const y1 = clamp01(b.y + b.h);
  return [
    Math.floor(r9(y0 * height)) - hh,
    Math.floor(r9(x0 * width)) - hw,
    Math.ceil(r9(y1 * height)) - hh,
    Math.ceil(r9(x1 * width)) - hw,
  ];
}

export function buildLayout(
  caption: string,
  boxes: Pick<Box, 'x' | 'y' | 'w' | 'h' | 'prompt' | 'label' | 'text'>[],
  width: number,
  height: number,
  meta?: string[],
): Layout {
  const items: LayoutItem[] = boxes.map((b) => {
    const item: LayoutItem = { label: b.label, caption: b.prompt.trim(), bbox: toBBox(b, width, height) };
    if (b.label === 'text') item.text = b.text;
    return item;
  });
  const summary: Layout['summary'] = { caption: caption.trim() };
  if (meta?.length) summary.meta = meta;
  return { summary, items, bbox_coord_space: 'abs_centralized', bbox_format: 'yxyx' };
}

export const layoutToPrompt = (l: Layout) => JSON.stringify(l);

/**
 * Pick output pixel size for an aspect ratio (w/h): ~megapixels total,
 * each side a multiple of 16 within MOSS's 512..2048 range.
 */
export function fitSize(aspect: number, megapixels = 1, multiple = 16, min = 512, max = 2048) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  let w = Math.sqrt(megapixels * 1e6 * a);
  let h = w / a;
  const down = Math.min(1, max / Math.max(w, h));
  w *= down;
  h *= down;
  const up = Math.max(1, min / Math.min(w, h));
  w *= up;
  h *= up;
  const snap = (v: number) => Math.min(max, Math.max(min, Math.round(v / multiple) * multiple));
  return { width: snap(w), height: snap(h) };
}
