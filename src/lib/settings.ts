import { useEffect, useState } from 'react';
import type { ProviderId } from './types';
import type { AspectChoice } from './size';

export interface Settings {
  provider: ProviderId;
  comfy: {
    url: string;
    unet: string;
    clip: string;
    vae: string;
    /** MOSS Image Edit model patch in models/model_patches. */
    patch: string;
    /** Set by "Test connection" when ApplyMossImageEdit node exists. */
    editAvailable: boolean;
    steps: number;
    cfg: number;
    editSteps: number;
    editCfg: number;
    skipLayerGuidance: boolean;
    referenceMaxEdge: number;
    negative: string;
  };
  fal: { key: string; steps: number; cfg: number };
  megapixels: number;
  aspect: AspectChoice;
}

export const DEFAULT_SETTINGS: Settings = {
  provider: 'demo',
  comfy: {
    url: 'http://127.0.0.1:8188',
    unet: 'moss_image_sft_int8_convrot.safetensors',
    clip: 'qwen3.5_9b_w4a8_gptq.safetensors',
    vae: 'flux2-vae.safetensors',
    patch: 'moss_image_edit.safetensors',
    editAvailable: false,
    steps: 25,
    cfg: 2.5,
    editSteps: 30,
    editCfg: 4,
    skipLayerGuidance: true,
    referenceMaxEdge: 512,
    negative: 'worst quality, bad anatomy, watermark, jpeg artifact',
  },
  fal: { key: '', steps: 50, cfg: 3 },
  megapixels: 1,
  aspect: 'match',
};

const KEY = 'moss-studio.settings.v1';

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const s = JSON.parse(raw) as Partial<Settings>;
    return {
      ...DEFAULT_SETTINGS,
      ...s,
      comfy: { ...DEFAULT_SETTINGS.comfy, ...s.comfy },
      fal: { ...DEFAULT_SETTINGS.fal, ...s.fal },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(load);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* storage blocked: settings just won't persist */
    }
  }, [settings]);
  return [settings, setSettings] as const;
}
