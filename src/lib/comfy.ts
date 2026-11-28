import type { GenRequest, Provider } from './types';
import type { Settings } from './settings';

type ComfySettings = Settings['comfy'];
type Link = [string, number];
export interface ComfyNode {
  class_type: string;
  inputs: Record<string, unknown>;
}
export type Workflow = Record<string, ComfyNode>;

export const OUTPUT_NODE = '9';

/**
 * Build a ComfyUI API-format graph for MOSS-Image.
 * - Text-to-image / layout: native MOSS nodes (UNETLoader + CLIPLoader type moss_image + Flux2 latent).
 * - With refImageName: MOSS Image Edit (ComfyUI-Moss-Image-Edit's ApplyMossImageEdit + model patch).
 * - With init + mask: the photo is VAE-encoded as the starting latent and only the (soft) masked
 *   area is denoised (SetLatentNoiseMask + DifferentialDiffusion) — works for edit and layout.
 */
export function buildWorkflow(req: GenRequest, s: ComfySettings, files: { ref?: string; init?: string; mask?: string } = {}): Workflow {
  const refImageName = files.ref;
  const edit = !!refImageName;
  const wf: Workflow = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: s.unet, weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: s.clip, type: 'moss_image', device: 'default' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: s.vae } },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: req.prompt, clip: ['2', 0] } },
    '5': { class_type: 'CLIPTextEncode', inputs: { text: req.negative ?? (edit ? '' : s.negative), clip: ['2', 0] } },
    '6': { class_type: 'EmptyFlux2LatentImage', inputs: { width: req.width, height: req.height, batch_size: 1 } },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['7', 0], vae: ['3', 0] } },
    [OUTPUT_NODE]: { class_type: 'SaveImage', inputs: { filename_prefix: 'moss-studio/gen', images: ['8', 0] } },
  };

  let model: Link = ['1', 0];
  let positive: Link = ['4', 0];
  let negative: Link = ['5', 0];

  if (edit) {
    wf['10'] = { class_type: 'ModelPatchLoader', inputs: { name: s.patch } };
    wf['11'] = { class_type: 'LoadImage', inputs: { image: refImageName } };
    wf['12'] = {
      class_type: 'ApplyMossImageEdit',
      inputs: {
        model,
        model_patch: ['10', 0],
        vae: ['3', 0],
        positive,
        negative,
        image: ['11', 0],
        reference_max_edge: s.referenceMaxEdge,
        strength: 1.0,
      },
    };
    model = ['12', 0];
    positive = ['12', 1];
    negative = ['12', 2];
  }

  if (s.skipLayerGuidance) {
    wf['15'] = {
      class_type: 'SkipLayerGuidanceDiTSimple',
      inputs: { model, double_layers: '', single_layers: '22', start_percent: 0, end_percent: edit ? 1 : 0.5 },
    };
    model = ['15', 0];
  }

  let latent: Link = ['6', 0];
  if (files.mask && (files.init || edit)) {
    let pixels: Link = ['11', 0];
    if (files.init && files.init !== refImageName) {
      wf['19'] = { class_type: 'LoadImage', inputs: { image: files.init } };
      pixels = ['19', 0];
    }
    wf['20'] = { class_type: 'ImageScale', inputs: { image: pixels, upscale_method: 'lanczos', width: req.width, height: req.height, crop: 'disabled' } };
    wf['21'] = { class_type: 'VAEEncode', inputs: { pixels: ['20', 0], vae: ['3', 0] } };
    wf['22'] = { class_type: 'LoadImageMask', inputs: { image: files.mask, channel: 'red' } };
    wf['23'] = { class_type: 'SetLatentNoiseMask', inputs: { samples: ['21', 0], mask: ['22', 0] } };
    wf['24'] = { class_type: 'DifferentialDiffusion', inputs: { model } };
    model = ['24', 0];
    latent = ['23', 0];
    delete wf['6'];
  }

  wf['7'] = {
    class_type: 'KSampler',
    inputs: {
      model,
      positive,
      negative,
      latent_image: latent,
      seed: req.seed,
      steps: edit ? s.editSteps : s.steps,
      cfg: edit ? s.editCfg : s.cfg,
      sampler_name: 'euler',
      scheduler: edit ? 'normal' : 'simple',
      denoise: 1,
    },
  };
  return wf;
}

const base = (url: string) => url.replace(/\/+$/, '');

function netError(url: string, e: unknown): Error {
  if (e instanceof DOMException && e.name === 'AbortError') return e as unknown as Error;
  return new Error(
    `Cannot reach ComfyUI at ${url}. Run it with --enable-cors-header "${location.origin}" and click Allow when the browser asks to access your local network.`,
  );
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    throw netError(url, e);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`ComfyUI ${res.status}: ${summarizeError(body)}`);
  }
  return (await res.json()) as T;
}

function summarizeError(body: string): string {
  try {
    const j = JSON.parse(body);
    const parts: string[] = [];
    if (j.error?.message) parts.push(j.error.message);
    for (const [id, ne] of Object.entries<any>(j.node_errors ?? {})) {
      for (const err of ne.errors ?? []) parts.push(`node ${id} (${ne.class_type}): ${err.message} ${err.details ?? ''}`.trim());
    }
    return parts.join(' | ') || body.slice(0, 400);
  } catch {
    return body.slice(0, 400);
  }
}

export async function probeComfy(url: string) {
  const u = base(url);
  const stats = await req<{ system: { comfyui_version?: string } }>(`${u}/system_stats`);
  const info = async (n: string) => {
    try {
      const j = await req<Record<string, unknown>>(`${u}/object_info/${n}`);
      return n in j;
    } catch {
      return false;
    }
  };
  const [edit, layout, flux2] = await Promise.all([
    info('ApplyMossImageEdit'),
    info('MOSSImageLayoutPrompt'),
    info('EmptyFlux2LatentImage'),
  ]);
  return { version: stats.system.comfyui_version ?? 'unknown', edit, layout, flux2 };
}

async function uploadImage(u: string, blob: Blob, kind = 'ref', signal?: AbortSignal): Promise<string> {
  const fd = new FormData();
  fd.append('image', blob, `moss-studio-${kind}-${Date.now()}.png`);
  fd.append('overwrite', 'true');
  const r = await req<{ name: string; subfolder?: string }>(`${u}/upload/image`, { method: 'POST', body: fd, signal });
  return r.subfolder ? `${r.subfolder}/${r.name}` : r.name;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });

const clientId = `moss-studio-${Math.random().toString(36).slice(2)}`;

export function comfyProvider(s: ComfySettings): Provider {
  const u = base(s.url);
  return {
    id: 'comfy',
    label: 'ComfyUI',
    caps: { reference: s.editAvailable, layout: true, inpaint: true },
    async generate(r, signal) {
      const ref = r.reference ? await uploadImage(u, r.reference, 'ref', signal) : undefined;
      const initBlob = r.init ?? r.reference;
      const init = r.mask && initBlob ? (initBlob === r.reference ? ref : await uploadImage(u, initBlob, 'init', signal)) : undefined;
      const mask = init && r.mask ? await uploadImage(u, r.mask, 'mask', signal) : undefined;
      const wf = buildWorkflow(r, s, { ref, init, mask });
      const { prompt_id } = await req<{ prompt_id: string }>(`${u}/prompt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: wf, client_id: clientId }),
        signal,
      });
      const post = (path: string, body: unknown) =>
        fetch(`${u}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
      // pending on the server → delete it; running → targeted interrupt (other prompts keep going)
      const onAbort = () => {
        post('/queue', { delete: [prompt_id] });
        post('/interrupt', { prompt_id });
      };
      if (signal?.aborted) onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });

      for (;;) {
        await sleep(1000, signal);
        const hist = await req<Record<string, any>>(`${u}/history/${prompt_id}`, { signal });
        const h = hist[prompt_id];
        if (!h) continue;
        const status = h.status?.status_str;
        if (status === 'error') {
          const msg = (h.status?.messages ?? []).find((m: any) => m[0] === 'execution_error')?.[1];
          throw new Error(`ComfyUI execution error${msg ? `: ${msg.node_type}: ${msg.exception_message}` : ''}`);
        }
        const img = h.outputs?.[OUTPUT_NODE]?.images?.[0];
        if (img) {
          const q = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder ?? '', type: img.type ?? 'output' });
          let res: Response;
          try {
            res = await fetch(`${u}/view?${q}`, { signal });
          } catch (e) {
            throw netError(u, e);
          }
          if (!res.ok) throw new Error(`ComfyUI /view ${res.status}`);
          return await res.blob();
        }
        if (h.status?.completed) throw new Error('ComfyUI finished without an image output');
      }
    },
  };
}
