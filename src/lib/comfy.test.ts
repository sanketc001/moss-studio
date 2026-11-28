import { describe, expect, it } from 'vitest';
import { buildWorkflow, OUTPUT_NODE } from './comfy';
import { DEFAULT_SETTINGS } from './settings';
import { describePosition, guidedInstruction, presetRequest } from './pipelines';
import { PRESETS } from './presets';
import type { Provider } from './types';

const s = DEFAULT_SETTINGS.comfy;
const req = { prompt: 'a red sneaker', width: 1024, height: 768, seed: 7 };

const links = (wf: ReturnType<typeof buildWorkflow>) => {
  // every [id, slot] input must point at an existing node
  for (const [id, n] of Object.entries(wf)) {
    for (const v of Object.values(n.inputs)) {
      if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string') {
        expect(wf[v[0]], `node ${id} -> ${v[0]}`).toBeDefined();
      }
    }
  }
};

describe('buildWorkflow', () => {
  it('text-to-image uses native MOSS nodes', () => {
    const wf = buildWorkflow(req, s);
    links(wf);
    expect(wf['2'].inputs).toMatchObject({ type: 'moss_image', clip_name: s.clip });
    expect(wf['6']).toMatchObject({ class_type: 'EmptyFlux2LatentImage', inputs: { width: 1024, height: 768 } });
    expect(wf['7'].inputs).toMatchObject({ steps: s.steps, cfg: s.cfg, seed: 7, model: ['15', 0] });
    expect(wf[OUTPUT_NODE].class_type).toBe('SaveImage');
    expect(Object.values(wf).some((n) => n.class_type === 'ApplyMossImageEdit')).toBe(false);
  });

  it('edit routes model + conditioning through ApplyMossImageEdit', () => {
    const wf = buildWorkflow(req, s, { ref: 'ref.png' });
    links(wf);
    expect(wf['11'].inputs.image).toBe('ref.png');
    expect(wf['12'].class_type).toBe('ApplyMossImageEdit');
    expect(wf['15'].inputs.model).toEqual(['12', 0]);
    expect(wf['7'].inputs).toMatchObject({ positive: ['12', 1], negative: ['12', 2], steps: s.editSteps, cfg: s.editCfg });
  });

  it('masked edit starts from the photo latent and only denoises the mask', () => {
    const wf = buildWorkflow(req, s, { ref: 'ref.png', init: 'ref.png', mask: 'mask.png' });
    links(wf);
    expect(wf['6']).toBeUndefined();
    expect(wf['22'].inputs).toMatchObject({ image: 'mask.png' });
    expect(wf['20'].inputs).toMatchObject({ image: ['11', 0], width: 1024, height: 768 });
    expect(wf['7'].inputs).toMatchObject({ latent_image: ['23', 0], model: ['24', 0] });
    expect(wf['24'].inputs.model).toEqual(['15', 0]);
  });

  it('masked layout fill starts from the photo without the Edit patch', () => {
    const wf = buildWorkflow({ ...req, isLayout: true }, s, { init: 'photo.png', mask: 'mask.png' });
    links(wf);
    expect(Object.values(wf).some((n) => n.class_type === 'ApplyMossImageEdit')).toBe(false);
    expect(wf['19'].inputs.image).toBe('photo.png');
    expect(wf['20'].inputs.image).toEqual(['19', 0]);
    expect(wf['7'].inputs.latent_image).toEqual(['23', 0]);
  });

  it('can disable skip-layer guidance', () => {
    const wf = buildWorkflow(req, { ...s, skipLayerGuidance: false });
    expect(wf['15']).toBeUndefined();
    expect(wf['7'].inputs.model).toEqual(['1', 0]);
  });
});

const photo = { blob: new Blob(['x']), url: '', width: 1200, height: 800, id: 'abc' };
const mk = (reference: boolean): Provider => ({ id: 'demo', label: '', caps: { reference, layout: true }, generate: async () => new Blob() });

describe('presetRequest', () => {
  const poster = PRESETS.find((p) => p.id === 'p-ad')!;

  it('uses the photo as reference when the provider supports edit', () => {
    const r = presetRequest(poster, { provider: mk(true), photo, subject: 'product', description: '', headline: 'SUMMER', megapixels: 1, aspect: 'match', seed: 1 });
    expect(r.reference).toBe(photo.blob);
    expect(r.prompt).toContain('"SUMMER"');
    expect(r.prompt).toContain('Keep the product identical to the photo');
  });

  it('names the product when described', () => {
    const r = presetRequest(PRESETS.find((p) => p.id === 'p-lifestyle')!, { provider: mk(true), photo, subject: 'product', description: 'A black Jio keypad phone.', headline: '', megapixels: 1, aspect: 'match', seed: 1 });
    expect(r.prompt.startsWith('Use the exact black Jio keypad phone from the photo. Place the black Jio keypad phone in a warm')).toBe(true);
    expect(r.prompt).toContain('Keep the black Jio keypad phone identical');
  });

  it('falls back to a layout JSON for post presets without edit', () => {
    const r = presetRequest(poster, { provider: mk(false), photo, subject: 'product', description: 'a white sneaker', headline: 'SUMMER', megapixels: 1, aspect: 'style', seed: 1 });
    expect(r.isLayout).toBe(true);
    const l = JSON.parse(r.prompt);
    expect(l.items[0]).toMatchObject({ label: 'text', text: 'SUMMER' });
    expect(l.items[1]).toMatchObject({ label: 'object', caption: 'a white sneaker' });
    expect(r.width % 16).toBe(0);
  });
});

describe('output size', () => {
  const p = (aspect: 'match' | 'style' | '9:16') => presetRequest(PRESETS.find((x) => x.id === 'p-ad')!, { provider: mk(true), photo, subject: 'product', description: '', headline: '', megapixels: 1, aspect, seed: 1 });
  it('matches the photo aspect by default', () => {
    const r = p('match');
    expect(Math.abs(r.width / r.height - 1.5)).toBeLessThan(0.02);
  });
  it('can use the style aspect or a fixed ratio', () => {
    expect(p('style').width / p('style').height).toBeCloseTo(0.8, 1);
    expect(p('9:16').width / p('9:16').height).toBeCloseTo(9 / 16, 1);
  });
});

describe('guidedInstruction', () => {
  const box = { id: '1', x: 0.7, y: 0.6, w: 0.25, h: 0.3, label: 'object' as const, text: '', prompt: '' };
  it('describes box positions', () => {
    expect(describePosition(box)).toBe('the area in the lower right of the image');
    expect(describePosition({ x: 0.3, y: 0.3, w: 0.4, h: 0.4 })).toBe('the area in the center of the image');
    expect(describePosition({ x: 0.3, y: 0, w: 0.4, h: 0.2 })).toBe('the area at the top center of the image');
    expect(describePosition({ x: 0.8, y: 0.4, w: 0.15, h: 0.3 })).toBe('the area on the right side of the image');
  });
  it('combines every prompted box into one edit instruction', () => {
    const t = guidedInstruction([
      { ...box, prompt: 'a plate of croissants' },
      { ...box, id: '2', x: 0.1, y: 0.05, w: 0.5, h: 0.15, label: 'text', text: 'GOOD MORNING', prompt: 'black serif' },
      { ...box, id: '3' },
    ]);
    expect(t.startsWith('Edit this photo: 1) in the area in the lower right of the image, replace the object or content there with a plate of croissants. 2) ')).toBe(true);
    expect(t).toContain('add the text "GOOD MORNING" written as black serif');
    expect(t).not.toContain('3)');
    expect(t).toContain('exactly unchanged');
  });
  it('keeps imperative prompts', () => {
    expect(guidedInstruction([{ ...box, prompt: 'Make the mug red.' }])).toContain('in the area in the lower right of the image: make the mug red.');
  });
});
