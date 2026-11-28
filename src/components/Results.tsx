import { useEffect, useState } from 'react';
import type { ResultItem } from '../lib/types';
import { download } from '../lib/image';

interface Props {
  items: ResultItem[];
  counts: { queued: number; running: number };
  onOpen: (item: ResultItem) => void;
  onUseAsSource: (item: ResultItem) => void;
  onCancel: (id: string) => void;
  onCancelAll: () => void;
  onRetry: (item: ResultItem) => void;
  onRemove: (item: ResultItem) => void;
  onClear: () => void;
}

function Elapsed({ since }: { since?: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!since) return null;
  const s = Math.max(0, Math.round((now - since) / 1000));
  return <span className="elapsed">{s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`}</span>;
}

export function Results({ items, counts, onOpen, onUseAsSource, onCancel, onCancelAll, onRetry, onRemove, onClear }: Props) {
  if (!items.length) {
    return (
      <section className="results empty">
        <p>Generated images land here — click one to view it full size. Keep clicking Generate to queue more; every job can be cancelled on its own.</p>
      </section>
    );
  }
  const active = counts.queued + counts.running;
  // running first, then the queue in run order, then finished (newest first)
  const rank = (i: ResultItem) => (i.status === 'pending' ? 0 : i.status === 'queued' ? 1 : 2);
  const sorted = [...items].sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? (a.position ?? 0) - (b.position ?? 0) : 0));
  return (
    <section className="results">
      <header>
        <h2>
          This session <span className="count">{items.filter((i) => i.status === 'done').length}/{items.length}</span>
          {active > 0 && <span className="count"> · {counts.running} running · {counts.queued} queued</span>}
        </h2>
        <div className="actions">
          {active > 0 && <button className="ghost sm danger-text" onClick={onCancelAll}>Cancel all</button>}
          <button className="ghost sm" onClick={onClear} title="Remove finished cards (queued and running jobs stay)">Clear finished</button>
        </div>
      </header>
      <div className="grid">
        {sorted.map((it) => (
          <figure key={it.id} className={`card ${it.status}`}>
            <button className="thumb" disabled={it.status !== 'done'} onClick={() => onOpen(it)} aria-label={`View ${it.title}`}>
              {it.status === 'done' && it.url && <img src={it.url} alt={it.title} loading="lazy" />}
              {it.status === 'pending' && (
                <span className="job">
                  <span className="spinner" aria-label="Generating" />
                  <Elapsed since={it.startedAt} />
                </span>
              )}
              {it.status === 'queued' && (
                <span className="job queued">
                  <strong>#{it.position ?? '…'}</strong>
                  <small>in queue</small>
                </span>
              )}
              {(it.status === 'error' || it.status === 'cancelled') && <p className={it.status === 'error' ? 'err' : 'muted small'}>{it.error}</p>}
            </button>
            <figcaption>
              <div>
                <strong>{it.title}</strong>
                <small>{it.detail}</small>
              </div>
              <div className="actions">
                {(it.status === 'queued' || it.status === 'pending') && (
                  <button className="ghost sm danger-text" title={it.status === 'queued' ? 'Remove from queue' : 'Stop this job'} onClick={() => onCancel(it.id)}>
                    {it.status === 'queued' ? '✕' : '■'}
                  </button>
                )}
                {(it.status === 'error' || it.status === 'cancelled') && (
                  <>
                    <button className="ghost sm" title="Queue again (same settings and seed)" onClick={() => onRetry(it)}>↻</button>
                    <button className="ghost sm" title="Remove card" onClick={() => onRemove(it)}>✕</button>
                  </>
                )}
                {it.status === 'done' && it.blob && (
                  <>
                    <button className="ghost sm" title="Download PNG" onClick={() => download(it.blob!, `moss-${it.title.replace(/\W+/g, '-').toLowerCase()}-${it.meta?.wm ?? it.id}.png`)}>↓</button>
                    <button className="ghost sm" title="Use as new source photo" onClick={() => onUseAsSource(it)}>↺</button>
                    <button className="ghost sm" title="Queue again with a new seed" onClick={() => onRetry(it)}>↻</button>
                  </>
                )}
              </div>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
