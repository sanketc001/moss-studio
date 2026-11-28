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
  /** True when prompt is a layout JSON (lets hosted APIs disable prompt expansion). */
  isLayout?: boolean;
}

export interface Capabilities {
  /** Can condition on a reference photo (MOSS Image Edit). */
  reference: boolean;
  /** Understands MOSS layout JSON prompts. */
  layout: boolean;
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
  status: 'pending' | 'done' | 'error';
  url?: string;
  blob?: Blob;
  error?: string;
  /** The exact prompt sent, for inspection. */
  prompt?: string;
}
