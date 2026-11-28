import type { Box, ProviderId, Subject } from './types';
import type { AspectChoice } from './size';
import type { Settings } from './settings';
import { isPng, readTextChunks, writeTextChunks } from './png';
import { detectWatermark, embedWatermark } from './watermark';
import { blobToImage, canvasToBlob, makeCanvas } from './image';

export const META_KEY = 'moss-studio';

export type EditStrategy = 'edit' | 'layout';

/** Everything needed to reproduce an image; embedded in every PNG we produce. */
export interface GenMeta {
  v: 1;
  app: 'MOSS Studio';
  /** Unique image id; also the 32-bit invisible watermark payload. */
  wm: number;
  createdAt: string;
  mode: 'preset' | 'edit';
  subject: Subject;
  preset?: { id: string; name: string };
  headline?: string;
  description?: string;
  edit?: { strategy: EditStrategy; caption: string; boxes: Box[]; lockOutside?: boolean };
  request: { prompt: string; negative?: string; width: number; height: number; seed: number; isLayout?: boolean; reference: boolean };
  output: { aspect: AspectChoice; megapixels: number };
  backend: {
    provider: ProviderId;
    comfy?: Pick<Settings['comfy'], 'unet' | 'clip' | 'vae' | 'patch' | 'steps' | 'cfg' | 'editSteps' | 'editCfg' | 'skipLayerGuidance' | 'referenceMaxEdge' | 'negative'>;
    fal?: Pick<Settings['fal'], 'steps' | 'cfg'>;
  };
  /** SHA-256 prefix of the source photo (looked up in the local gallery on restore). */
  sourceId?: string;
}

export const newWatermarkId = () => crypto.getRandomValues(new Uint32Array(1))[0] || 1;

export async function sha256Hex(blob: Blob, chars = 16) {
  const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(d).slice(0, chars / 2), (b) => b.toString(16).padStart(2, '0')).join('');
}

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);

/** XMP with the IPTC digital-source-type used by platforms to label AI imagery. */
function xmp(m: GenMeta) {
  const type = m.request.reference ? 'compositeWithTrainedAlgorithmicMedia' : 'trainedAlgorithmicMedia';
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"
 Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/${type}"
 xmp:CreatorTool="MOSS Studio (MOSS-Image)" xmp:CreateDate="${m.createdAt}">
<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${esc(m.request.prompt.slice(0, 2000))}</rdf:li></rdf:Alt></dc:description>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="r"?>`;
}

/**
 * Re-encode as PNG with the invisible watermark, our settings JSON, an XMP AI-provenance
 * packet, and any ComfyUI workflow chunks carried over from the backend output.
 */
export async function stampImage(blob: Blob, meta: GenMeta): Promise<Blob> {
  const srcBytes = new Uint8Array(await blob.arrayBuffer());
  const keep = isPng(srcBytes) ? readTextChunks(srcBytes) : {};
  const img = await blobToImage(blob);
  const { c, ctx } = makeCanvas(img.naturalWidth, img.naturalHeight);
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  embedWatermark(data.data, c.width, c.height, meta.wm);
  ctx.putImageData(data, 0, 0);
  const png = new Uint8Array(await (await canvasToBlob(c)).arrayBuffer());
  const out = writeTextChunks(png, [
    { key: 'Software', value: 'MOSS Studio' },
    { key: 'Description', value: meta.request.prompt, utf8: true },
    { key: META_KEY, value: JSON.stringify(meta), utf8: true },
    { key: 'XML:com.adobe.xmp', value: xmp(meta), utf8: true },
    // ComfyUI graph: lets the same file be dropped into ComfyUI too
    ...['prompt', 'workflow'].filter((k) => keep[k]).map((k) => ({ key: k, value: keep[k], utf8: true })),
  ]);
  return new Blob([out], { type: 'image/png' });
}

export interface ImageInfo {
  meta?: GenMeta;
  /** Watermark id recovered from pixels (works when metadata was stripped). */
  wm?: number;
  /** ComfyUI graph present. */
  comfy?: boolean;
}

export async function readImageInfo(blob: Blob): Promise<ImageInfo> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const info: ImageInfo = {};
  if (isPng(bytes)) {
    const t = readTextChunks(bytes);
    info.comfy = !!t.prompt;
    try {
      const m = t[META_KEY] ? (JSON.parse(t[META_KEY]) as GenMeta) : undefined;
      if (m?.app === 'MOSS Studio') info.meta = m;
    } catch {
      /* corrupted metadata — fall back to the watermark */
    }
  }
  if (info.meta) {
    info.wm = info.meta.wm;
    return info;
  }
  try {
    const img = await blobToImage(blob);
    const { c, ctx } = makeCanvas(img.naturalWidth, img.naturalHeight);
    ctx.drawImage(img, 0, 0);
    const r = detectWatermark(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    if (r) info.wm = r.id;
  } catch {
    /* not decodable */
  }
  return info;
}
