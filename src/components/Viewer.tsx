import { useEffect, useState } from 'react';
import type { GenMeta } from '../lib/meta';
import { download } from '../lib/image';
import { getSource } from '../lib/gallery';

export interface ViewItem {
  id: string;
  title: string;
  detail: string;
  thumbUrl?: string;
  meta?: GenMeta;
  getBlob: () => Promise<Blob | undefined>;
}

interface Props {
  items: ViewItem[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  onUseAsSource: (blob: Blob) => void;
  onRestore: (m: GenMeta) => void;
  onDelete?: (id: string) => void;
}

const fileName = (it: ViewItem) => `moss-${it.title.replace(/\W+/g, '-').toLowerCase()}-${it.meta?.wm ?? it.id}.png`;

export function Viewer({ items, index, onIndex, onClose, onUseAsSource, onRestore, onDelete }: Props) {
  const it = items[index];
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [srcUrl, setSrcUrl] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [dims, setDims] = useState<string>('');

  useEffect(() => {
    let live = true;
    let u: string | null = null;
    setBlob(null);
    setUrl(null);
    setZoom(false);
    it?.getBlob().then((b) => {
      if (!live || !b) return;
      u = URL.createObjectURL(b);
      setBlob(b);
      setUrl(u);
    });
    return () => {
      live = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [it]);

  useEffect(() => {
    let live = true;
    let u: string | null = null;
    setSrcUrl(null);
    const id = it?.meta?.sourceId;
    if (id && it.meta?.request.reference)
      getSource(id)
        .then((b) => {
          if (live && b) setSrcUrl((u = URL.createObjectURL(b)));
        })
        .catch(() => {});
    return () => {
      live = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [it]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && index < items.length - 1) onIndex(index + 1);
      else if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      else if (e.key === 'c' && srcUrl) setCompare((v) => !v);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [index, items.length, onClose, onIndex, srcUrl]);

  if (!it) return null;
  const m = it.meta;
  const shown = compare && srcUrl ? srcUrl : url ?? it.thumbUrl;

  return (
    <div className="viewer" role="dialog" aria-label={`Image viewer: ${it.title}`}>
      <div className={`viewer-stage${zoom ? ' zoom' : ''}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
        {shown && (
          <img
            src={shown}
            alt={it.title}
            onClick={() => setZoom((z) => !z)}
            onLoad={(e) => !compare && setDims(`${e.currentTarget.naturalWidth}×${e.currentTarget.naturalHeight}`)}
            title={zoom ? 'Click to fit' : 'Click for 100%'}
          />
        )}
        {compare && <span className="viewer-badge">Source photo</span>}
        {index > 0 && <button className="nav prev" aria-label="Previous" onClick={() => onIndex(index - 1)}>‹</button>}
        {index < items.length - 1 && <button className="nav next" aria-label="Next" onClick={() => onIndex(index + 1)}>›</button>}
      </div>
      <aside className="viewer-side">
        <header>
          <div>
            <strong>{it.title}</strong>
            <small>{index + 1} / {items.length} · {dims || it.detail}</small>
          </div>
          <button className="ghost sm" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="viewer-actions">
          <button className="primary sm" disabled={!blob} onClick={() => blob && download(blob, fileName(it))}>Download PNG</button>
          {m && <button className="ghost sm" onClick={() => onRestore(m)} title="Load every setting used for this image">Restore settings</button>}
          <button className="ghost sm" disabled={!blob} onClick={() => blob && onUseAsSource(blob)}>Use as source</button>
          {srcUrl && (
            <button className={`ghost sm${compare ? ' on' : ''}`} onClick={() => setCompare((v) => !v)} title="Toggle source photo (C)">
              {compare ? 'Show result' : 'Compare source'}
            </button>
          )}
          {onDelete && <button className="ghost sm danger-text" onClick={() => onDelete(it.id)}>Delete</button>}
        </div>
        {m ? (
          <dl className="meta">
            <dt>Mode</dt>
            <dd>{m.mode === 'preset' ? `Style · ${m.preset?.name ?? ''}` : `Edit · ${m.edit?.strategy === 'layout' ? 'layout recompose' : m.edit?.lockOutside === false ? 'guided edit (whole photo)' : 'guided edit (boxes only)'}`} · {m.subject}</dd>
            <dt>Output</dt>
            <dd>{m.request.width}×{m.request.height} · {m.output.aspect} · {m.output.megapixels} MP</dd>
            <dt>Seed</dt>
            <dd>{m.request.seed}</dd>
            <dt>Backend</dt>
            <dd>
              {m.backend.provider}
              {m.backend.comfy && ` · ${m.request.reference ? `${m.backend.comfy.editSteps} steps · cfg ${m.backend.comfy.editCfg}` : `${m.backend.comfy.steps} steps · cfg ${m.backend.comfy.cfg}`}`}
            </dd>
            {m.edit && m.edit.boxes.length > 0 && (
              <>
                <dt>Boxes</dt>
                <dd>
                  <ol>{m.edit.boxes.map((b) => <li key={b.id}>{b.label === 'text' ? `“${b.text}” ` : ''}{b.prompt}</li>)}</ol>
                </dd>
              </>
            )}
            <dt>Created</dt>
            <dd>{new Date(m.createdAt).toLocaleString()}</dd>
            <dt>Provenance</dt>
            <dd>Invisible watermark #{m.wm.toString(16)} · IPTC “AI generated” XMP · settings embedded</dd>
            <dt>Prompt <button className="link" onClick={() => navigator.clipboard?.writeText(m.request.prompt)}>copy</button></dt>
            <dd><pre>{pretty(m.request.prompt)}</pre></dd>
          </dl>
        ) : (
          <p className="muted small">No metadata for this image.</p>
        )}
      </aside>
    </div>
  );
}

function pretty(p: string) {
  try {
    return JSON.stringify(JSON.parse(p), null, 2);
  } catch {
    return p;
  }
}
