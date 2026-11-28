import { describe, expect, it } from 'vitest';
import { buildWorkflow, OUTPUT_NODE } from './comfy';
import { DEFAULT_SETTINGS } from './settings';
import { presetRequest, regionInstruction } from './pipelines';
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
    const wf = buildWorkflow(req, s, 'ref.png');
    links(wf);
    expect(wf['11'].inputs.image).toBe('ref.png');
    expect(wf['12'].class_type).toBe('ApplyMossImageEdit');
    expect(wf['15'].inputs.model).toEqual(['12', 0]);
    expect(wf['7'].inputs).toMatchObject({ positive: ['12', 1], negative: ['12', 2], steps: s.editSteps, cfg: s.editCfg });
  });

  it('can disable skip-layer guidance', () => {
    const wf = buildWorkflow(req, { ...s, skipLayerGuidance: false });
    expect(wf['15']).toBeUndefined();
    expect(wf['7'].inputs.model).toEqual(['1', 0]);
  });
});

describe('presetRequest', () => {
  const photo = { blob: new Blob(['x']), url: '', width: 100, height: 100 };
  const mk = (reference: boolean): Provider => ({ id: 'demo', label: '', caps: { reference, layout: true }, generate: async () => new Blob() });
  const poster = PRESETS.find((p) => p.id === 'p-ad')!;

  it('uses the photo as reference when the provider supports edit', () => {
    const r = presetRequest(poster, { provider: mk(true), photo, subject: 'product', description: '', headline: 'SUMMER', megapixels: 1 });
    expect(r.reference).toBe(photo.blob);
    expect(r.prompt).toContain('"SUMMER"');
    expect(r.prompt).toContain("product's exact shape");
  });

  it('falls back to a layout JSON for post presets without edit', () => {
    const r = presetRequest(poster, { provider: mk(false), photo, subject: 'product', description: 'a white sneaker', headline: 'SUMMER', megapixels: 1 });
    expect(r.isLayout).toBe(true);
    const l = JSON.parse(r.prompt);
    expect(l.items[0]).toMatchObject({ label: 'text', text: 'SUMMER' });
    expect(l.items[1]).toMatchObject({ label: 'object', caption: 'a white sneaker' });
    expect(r.width % 16).toBe(0);
  });
});

describe('regionInstruction', () => {
  const box = { id: '1', x: 0, y: 0, w: 1, h: 1, label: 'object' as const, text: '' };
  it('quotes text boxes', () => {
    expect(regionInstruction({ ...box, label: 'text', text: 'OPEN', prompt: 'neon sign' })).toContain('"OPEN"');
  });
  it('wraps plain descriptions as an edit instruction', () => {
    expect(regionInstruction({ ...box, prompt: 'a silver cap' })).toMatch(/^Change the object .* into a silver cap/);
  });
  it('keeps imperative prompts as-is', () => {
    expect(regionInstruction({ ...box, prompt: 'Make the cap silver.' })).toMatch(/^Make the cap silver\. Keep/);
  });
});
