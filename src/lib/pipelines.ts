import type { Box, GenRequest, Provider, ResultItem, Subject } from './types';
import { buildLayout, fitSize, layoutToPrompt } from './layout';
import { defaultHeadline, editInstruction, fill, type Preset } from './presets';
import { blobToImage, canvasToBlob, cropToBlob, featherComposite, makeCanvas, padRect } from './image';

export interface Photo {
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

type Emit = (item: ResultItem) => void;

const newSeed = () => Math.floor(Math.random() * 2 ** 31);
let counter = 0;
const uid = () => `r${Date.now().toString(36)}${(counter++).toString(36)}`;

async function run(provider: Provider, base: Omit<ResultItem, 'status'>, req: GenRequest, emit: Emit, signal?: AbortSignal) {
  emit({ ...base, status: 'pending', prompt: req.prompt });
  try {
    const blob = await provider.generate(req, signal);
    const item: ResultItem = { ...base, status: 'done', blob, url: URL.createObjectURL(blob), prompt: req.prompt };
    emit(item);
    return item;
  } catch (e) {
    emit({ ...base, status: 'error', error: (e as Error).message, prompt: req.prompt });
    if ((e as Error).name === 'AbortError') throw e;
    return null;
  }
}

/** Build the request for one preset, picking edit (photo reference) or text/layout generation. */
export function presetRequest(
  p: Preset,
  o: { provider: Provider; photo: Photo; subject: Subject; description: string; headline: string; megapixels: number },
): GenRequest {
  const { width, height } = fitSize(p.aspect, o.megapixels);
  const headline = o.headline.trim() || defaultHeadline(o.subject);
  if (o.provider.caps.reference) {
    return { prompt: editInstruction(p, o.subject, headline), width, height, seed: newSeed(), reference: o.photo.blob, negative: '' };
  }
  const desc = o.description.trim() || `the ${o.subject}`;
  const caption = fill(p.caption, { subject: desc });
  if (p.post && o.provider.caps.layout) {
    const layout = buildLayout(
      caption,
      [
        { ...p.post.text, label: 'text', text: headline },
        { ...p.post.subject, prompt: desc, label: o.subject === 'person' ? 'character' : 'object', text: '' },
      ],
      width,
      height,
      ['poster'],
    );
    return { prompt: layoutToPrompt(layout), isLayout: true, width, height, seed: newSeed() };
  }
  return { prompt: caption, width, height, seed: newSeed() };
}

export async function runPresets(
  o: {
    provider: Provider; photo: Photo; subject: Subject; description: string; headline: string;
    presets: Preset[]; variations: number; megapixels: number;
  },
  emit: Emit,
  signal?: AbortSignal,
) {
  const group = uid();
  for (const p of o.presets) {
    for (let v = 0; v < o.variations; v++) {
      const req = presetRequest(p, o);
      await run(o.provider, {
        id: uid(), group, title: p.name + (o.variations > 1 ? ` · v${v + 1}` : ''),
        detail: `${req.width}×${req.height} · ${req.reference ? 'edit' : req.isLayout ? 'layout' : 't2i'} · seed ${req.seed}`,
      }, req, emit, signal);
    }
  }
}

const IMPERATIVE = /^(change|replace|make|turn|add|remove|put|place|swap|convert|transform|recolou?r|paint|give|erase|delete|edit|set)\b/i;
const KEEP_REST = 'Keep the background, surroundings, framing, perspective, lighting and colors of everything else exactly unchanged.';

/** MOSS Image Edit wants instructions ("change X to Y"), not captions; wrap plain descriptions. */
export function regionInstruction(b: Box) {
  const p = b.prompt.trim().replace(/\.$/, '');
  if (b.label === 'text') return `Add the text "${b.text}" in the center of this image${p ? `, styled as ${p}` : ''}. ${KEEP_REST}`;
  if (IMPERATIVE.test(p)) return `${p}. ${KEEP_REST}`;
  return `Change the object in the center of this image into ${p}, matching the scene's lighting and perspective. ${KEEP_REST}`;
}

/**
 * Regional edit: each box is cropped (with context padding), regenerated with MOSS Image Edit
 * using its own prompt, then feather-composited back onto the photo. Emits one result per
 * box plus the final composite.
 */
export async function runRegional(
  o: { provider: Provider; photo: Photo; boxes: Box[]; megapixels: number; pad: number },
  emit: Emit,
  signal?: AbortSignal,
) {
  const group = uid();
  const src = await blobToImage(o.photo.blob);
  const W = src.naturalWidth;
  const H = src.naturalHeight;
  const { c: out, ctx } = makeCanvas(W, H);
  ctx.drawImage(src, 0, 0);
  const compositeId = uid();
  const compositeBase = { id: compositeId, group, title: 'Composite', detail: `${o.boxes.length} region(s) · ${W}×${H}` };
  emit({ ...compositeBase, status: 'pending' });

  let applied = 0;
  for (const [i, b] of o.boxes.entries()) {
    const inner = { x: b.x * W, y: b.y * H, w: b.w * W, h: b.h * H };
    const outer = padRect(inner, o.pad, W, H);
    const reference = await cropToBlob(out, outer); // chain edits: later boxes see earlier results
    const { width, height } = fitSize(outer.w / outer.h, Math.min(o.megapixels, 1));
    const req: GenRequest = { prompt: regionInstruction(b), width, height, seed: newSeed(), reference, negative: '' };
    const r = await run(o.provider, { id: uid(), group, title: `Box ${i + 1}`, detail: b.prompt.slice(0, 60) || b.text }, req, emit, signal);
    if (!r?.blob) continue;
    const patch = await blobToImage(r.blob);
    // only the box is replaced; the padding was context and fades back to the original
    featherComposite(out, patch, outer, inner, Math.max(6, Math.min(48, o.pad * Math.min(inner.w, inner.h))));
    applied++;
  }
  if (!applied) {
    emit({ ...compositeBase, status: 'error', error: 'No region succeeded' });
    return;
  }
  const blob = await canvasToBlob(out);
  emit({ ...compositeBase, status: 'done', blob, url: URL.createObjectURL(blob) });
}

/**
 * Layout recompose: boxes + captions become a MOSS layout JSON; generates a new image whose
 * composition follows the boxes. Optionally conditions on the photo (Edit patch) for identity.
 */
export async function runLayout(
  o: { provider: Provider; photo: Photo | null; boxes: Box[]; caption: string; megapixels: number; useReference: boolean; count: number },
  emit: Emit,
  signal?: AbortSignal,
) {
  const group = uid();
  const aspect = o.photo ? o.photo.width / o.photo.height : 1;
  const { width, height } = fitSize(aspect, o.megapixels);
  const layout = buildLayout(o.caption || 'A high quality photograph', o.boxes, width, height);
  const prompt = layoutToPrompt(layout);
  for (let i = 0; i < o.count; i++) {
    const reference = o.useReference && o.provider.caps.reference && o.photo ? o.photo.blob : undefined;
    const req: GenRequest = { prompt, isLayout: true, width, height, seed: newSeed(), reference };
    await run(o.provider, {
      id: uid(), group, title: `Layout${o.count > 1 ? ` · v${i + 1}` : ''}`,
      detail: `${width}×${height} · ${o.boxes.length} box(es)${reference ? ' · ref' : ''} · seed ${req.seed}`,
    }, req, emit, signal);
  }
}
