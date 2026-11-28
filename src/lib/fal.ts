import type { Provider } from './types';
import type { Settings } from './settings';

/** fal.ai hosted MOSS-Image (text-to-image + layout JSON; no reference image input). */
export function falProvider(s: Settings['fal']): Provider {
  return {
    id: 'fal',
    label: 'fal.ai',
    caps: { reference: false, layout: true },
    async generate(r, signal) {
      if (!s.key) throw new Error('Add your fal.ai API key in Settings.');
      const res = await fetch('https://fal.run/fal-ai/moss-image', {
        method: 'POST',
        signal,
        headers: { Authorization: `Key ${s.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: r.prompt,
          negative_prompt: r.negative ?? '',
          image_size: { width: r.width, height: r.height },
          num_inference_steps: s.steps,
          guidance_scale: s.cfg,
          seed: r.seed,
          num_images: 1,
          output_format: 'png',
          // Our own layout JSON must not be rewritten by fal's layout planner.
          enable_prompt_expansion: !r.isLayout,
        }),
      });
      if (!res.ok) throw new Error(`fal.ai ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const j = (await res.json()) as { images?: { url: string }[] };
      const url = j.images?.[0]?.url;
      if (!url) throw new Error('fal.ai returned no image');
      return await (await fetch(url, { signal })).blob();
    },
  };
}
