import type { ResultItem } from '../lib/types';
import { download } from '../lib/image';

interface Props {
  items: ResultItem[];
  onOpen: (item: ResultItem) => void;
  onUseAsSource: (item: ResultItem) => void;
  onClear: () => void;
}

export function Results({ items, onOpen, onUseAsSource, onClear }: Props) {
  if (!items.length) {
    return (
      <section className="results empty">
        <p>Generated images land here — click one to view it full size. Everything is also kept in the Gallery.</p>
      </section>
    );
  }
  return (
    <section className="results">
      <header>
        <h2>This session <span className="count">{items.filter((i) => i.status === 'done').length}/{items.length}</span></h2>
        <button className="ghost sm" onClick={onClear}>Clear</button>
      </header>
      <div className="grid">
        {items.map((it) => (
          <figure key={it.id} className={`card ${it.status}`}>
            <button className="thumb" disabled={it.status !== 'done'} onClick={() => onOpen(it)} aria-label={`View ${it.title}`}>
              {it.status === 'done' && it.url && <img src={it.url} alt={it.title} loading="lazy" />}
              {it.status === 'pending' && <div className="spinner" aria-label="Generating" />}
              {it.status === 'error' && <p className="err">{it.error}</p>}
            </button>
            <figcaption>
              <div>
                <strong>{it.title}</strong>
                <small>{it.detail}</small>
              </div>
              {it.status === 'done' && it.blob && (
                <div className="actions">
                  <button className="ghost sm" title="Download PNG" onClick={() => download(it.blob!, `moss-${it.title.replace(/\W+/g, '-').toLowerCase()}-${it.meta?.wm ?? it.id}.png`)}>↓</button>
                  <button className="ghost sm" title="Use as new source photo" onClick={() => onUseAsSource(it)}>↺</button>
                </div>
              )}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
