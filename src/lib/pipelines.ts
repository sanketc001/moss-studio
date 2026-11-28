import type { Box, GenRequest, Provider, ResultItem, Subject } from './types';
import { buildLayout, layoutToPrompt } from './layout';
import { defaultHeadline, editInstruction, fill, type Preset } from './presets';
import { outputSize, type AspectChoice } from './size';
import { boxMask } from './image';
import { newWatermarkId, stampImage, type EditStrategy, type GenMeta } from './meta';

export interface Photo {
  blob: Blob;
  url: string;
  width: number;
  height: number;
  /** Content hash; keys the photo in the local gallery so restores can bring it back. */
  id: string;
}

type Emit = (item: ResultItem) => void;

/** Shared settings snapshot every generated image carries in its metadata. */
export type MetaBase = Pick<GenMeta, 'subject' | 'backend' | 'output' | 'sourceId'>;

export interface Common {
  provider: Provider;
  photo: Photo | null;
  aspect: AspectChoice;
  megapixels: number;
  /** Fixed seed (variation i uses seed + i); random when undefined. */
  seed?: number;
  meta: MetaBase;
}

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);
const seedFor = (c: Common, i: number) => (c.seed === undefined ? randomSeed() : (c.seed + i) % 2 ** 31);
let counter = 0;
const uid = () => `r${Date.now().toString(36)}${(counter++).toString(36)}`;

async function run(
  c: Common,
  base: Omit<ResultItem, 'status'>,
  req: GenRequest,
  meta: Omit<GenMeta, 'v' | 'app' | 'wm' | 'createdAt' | 'request'>,
  emit: Emit,
  signal?: AbortSignal,
) {
  emit({ ...base, status: 'pending', prompt: req.prompt });
  try {
    const raw = await c.provider.generate(req, signal);
    const m: GenMeta = {
      v: 1, app: 'MOSS Studio', wm: newWatermarkId(), createdAt: new Date().toISOString(), ...meta,
      request: { prompt: req.prompt, negative: req.negative, width: req.width, height: req.height, seed: req.seed, isLayout: req.isLayout, reference: !!req.reference },
    };
    const blob = await stampImage(raw, m);
    const item: ResultItem = { ...base, status: 'done', blob, url: URL.createObjectURL(blob), prompt: req.prompt, meta: m };
    emit(item);
    return item;
  } catch (e) {
    emit({ ...base, status: 'error', error: (e as Error).message, prompt: req.prompt });
    if ((e as Error).name === 'AbortError') throw e;
    return null;
  }
}

const photoAspect = (p: Photo | null) => (p ? p.width / p.height : null);

/** Build the request for one preset, picking edit (photo reference) or text/layout generation. */
export function presetRequest(
  p: Preset,
  o: Pick<Common, 'provider' | 'photo' | 'aspect' | 'megapixels'> & { subject: Subject; description: string; headline: string; seed: number },
): GenRequest {
  const { width, height } = outputSize(o.aspect, o.megapixels, photoAspect(o.photo), p.aspect);
  const headline = o.headline.trim() || defaultHeadline(o.subject);
  const seed = o.seed;
  if (o.provider.caps.reference && o.photo) {
    return { prompt: editInstruction(p, o.subject, headline), width, height, seed, reference: o.photo.blob, negative: '' };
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
    return { prompt: layoutToPrompt(layout), isLayout: true, width, height, seed };
  }
  return { prompt: caption, width, height, seed };
}

export async function runPresets(
  o: Common & { subject: Subject; description: string; headline: string; presets: Preset[]; variations: number },
  emit: Emit,
  signal?: AbortSignal,
) {
  const group = uid();
  for (const p of o.presets) {
    for (let v = 0; v < o.variations; v++) {
      const req = presetRequest(p, { ...o, seed: seedFor(o, v) });
      await run(
        o,
        {
          id: uid(), group, title: p.name + (o.variations > 1 ? ` · v${v + 1}` : ''),
          detail: `${req.width}×${req.height} · ${req.reference ? 'edit' : req.isLayout ? 'layout' : 't2i'} · seed ${req.seed}`,
        },
        req,
        { ...o.meta, mode: 'preset', preset: { id: p.id, name: p.name }, headline: o.headline, description: o.description },
        emit,
        signal,
      );
    }
  }
}

/** Plain-language position of a box, e.g. "upper right". */
export function describePosition(b: Pick<Box, 'x' | 'y' | 'w' | 'h'>) {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const h = cx < 0.36 ? 'left' : cx > 0.64 ? 'right' : '';
  const v = cy < 0.36 ? 'upper' : cy > 0.64 ? 'lower' : '';
  const where = v && h ? `in the ${v} ${h}` : v ? `at the ${v === 'upper' ? 'top' : 'bottom'} center` : h ? `on the ${h} side` : 'in the center';
  const size = b.w * b.h > 0.35 ? 'large area' : b.w * b.h < 0.04 ? 'small area' : 'area';
  return `the ${size} ${where} of the image`;
}

// no "boxes" wording: MOSS takes it literally (it drew cardboard boxes in tests)
const MASKED_LAYOUT_CAPTION = 'A realistic, high quality photograph. Every listed element blends naturally into the existing scene, matching its lighting, perspective and scale.';

const IMPERATIVE = /^(change|replace|make|turn|add|remove|put|place|swap|convert|transform|recolou?r|paint|give|erase|delete|edit|set)\b/i;
const KEEP_REST = 'Keep everything else in the photo exactly unchanged: same composition, framing, background, lighting and colors.';

function boxChange(b: Box) {
  const p = b.prompt.trim().replace(/\.$/, '');
  const at = describePosition(b);
  if (b.label === 'text') return `in ${at}, add the text "${b.text.trim()}"${p ? ` written as ${p}` : ''}`;
  if (IMPERATIVE.test(p)) return `in ${at}: ${p.charAt(0).toLowerCase()}${p.slice(1)}`;
  const what = b.label === 'character' ? 'person' : 'object';
  return `in ${at}, replace the ${what} or content there with ${p}`;
}

/** One MOSS Image Edit instruction that applies every box's change to the whole photo. */
export function guidedInstruction(boxes: Box[], caption = '') {
  const used = boxes.filter((b) => b.prompt.trim() || b.text.trim());
  const changes = used.map((b, i) => (used.length > 1 ? `${i + 1}) ` : '') + boxChange(b) + '.');
  const lead = caption.trim() ? `${caption.trim().replace(/\.$/, '')}. ` : '';
  return `${lead}Edit this photo: ${changes.join(' ')} Match the scene's perspective, scale and lighting. ${KEEP_REST}`;
}

/**
 * Edit Mode. `edit`: MOSS Image Edit applies every box's prompt in one pass, guided by box
 * position; with lockOutside the sampler only denoises (soft) box areas, so the rest of the
 * photo is kept. `layout`: boxes become a MOSS layout JSON and a new image is composed
 * to match them (text-to-image; the photo only sets the canvas).
 */
export async function runEdit(
  o: Common & { strategy: EditStrategy; boxes: Box[]; caption: string; count: number; lockOutside: boolean },
  emit: Emit,
  signal?: AbortSignal,
) {
  const group = uid();
  const reference = o.strategy === 'edit' ? o.photo?.blob : undefined;
  const isLayout = o.strategy === 'layout';
  const used = o.boxes.filter((b) => b.prompt.trim() || b.text.trim());
  // with lockOutside the photo is the starting point for both strategies (layout needs no Edit node)
  const masked = o.lockOutside && !!o.photo && used.length > 0 && (o.provider.caps.reference || (isLayout && o.provider.caps.inpaint));
  // edits keep the photo's shape (boxes are drawn on it); only a new layout image can be reshaped
  const { width, height } = outputSize(masked || reference || o.aspect === 'style' ? 'match' : o.aspect, o.megapixels, photoAspect(o.photo));
  const prompt = isLayout
    ? layoutToPrompt(buildLayout(o.caption.trim() || (masked ? MASKED_LAYOUT_CAPTION : 'A high quality photograph'), isLayout && masked ? used : o.boxes, width, height))
    : guidedInstruction(o.boxes, o.caption);
  const mask = masked ? await boxMask(used, width, height, Math.max(8, Math.round(0.03 * Math.min(width, height)))) : undefined;
  const init = mask ? o.photo!.blob : undefined;
  for (let i = 0; i < o.count; i++) {
    const req: GenRequest = { prompt, isLayout, width, height, seed: seedFor(o, i), reference, mask, init, negative: reference ? '' : undefined };
    await run(
      o,
      {
        id: uid(), group, title: `${isLayout ? 'Layout' : 'Edit'}${o.count > 1 ? ` · v${i + 1}` : ''}`,
        detail: `${width}×${height} · ${used.length} box(es)${mask ? ' · boxes only' : reference ? ' · whole photo' : ' · new image'} · seed ${req.seed}`,
      },
      req,
      { ...o.meta, mode: 'edit', edit: { strategy: o.strategy, caption: o.caption, boxes: o.boxes, lockOutside: o.lockOutside } },
      emit,
      signal,
    );
  }
}
