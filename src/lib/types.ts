import type { GenMeta } from './meta';

export type Subject = 'product' | 'place' | 'person';
export type BoxLabel = 'object' | 'character' | 'text';

/** Bounding box in normalized image coords (0..1, origin top-left). */
export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  prompt: string;
  label: BoxLabel;
  /** Exact text to render when label === 'text'. */
  text: string;
}

export interface GenRequest {
  /** Plain prompt, edit instruction, or a MOSS layout JSON string. */
  prompt: string;
  negative?: string;
  width: number;
  height: number;
  seed: number;
  /** When set, the provider runs MOSS Image Edit with this as the reference image. */
  reference?: Blob;
  /**
   * Optional soft mask (grayscale PNG at width×height, white = regenerate) plus the photo to
   * start from: the sampler only denoises the masked area, so the rest of the photo stays put.
   */
  mask?: Blob;
  init?: Blob;
  /** True when prompt is a layout JSON (lets hosted APIs disable prompt expansion). */
  isLayout?: boolean;
}

export interface Capabilities {
  /** Can condition on a reference photo (MOSS Image Edit). */
  reference: boolean;
  /** Understands MOSS layout JSON prompts. */
  layout: boolean;
  /** Can start from a photo + mask and only regenerate the masked area. */
  inpaint?: boolean;
}

export interface Provider {
  id: ProviderId;
  label: string;
  caps: Capabilities;
  generate(req: GenRequest, signal?: AbortSignal): Promise<Blob>;
}

export type ProviderId = 'demo' | 'comfy' | 'fal';

export interface ResultItem {
  id: string;
  group: string;
  title: string;
  detail: string;
  /** queued → pending (running) → done | error | cancelled */
  status: 'queued' | 'pending' | 'done' | 'error' | 'cancelled';
  /** 1-based place in the queue while queued. */
  position?: number;
  startedAt?: number;
  url?: string;
  blob?: Blob;
  error?: string;
  /** The exact prompt sent, for inspection. */
  prompt?: string;
  /** Embedded settings (also inside the PNG). */
  meta?: GenMeta;
}
