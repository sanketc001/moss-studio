import type { ResultItem } from '../lib/types';
import { download } from '../lib/image';

interface Props {
  items: ResultItem[];
  onUseAsSource: (item: ResultItem) => void;
  onClear: () => void;
}

export function Results({ items, onUseAsSource, onClear }: Props) {
  if (!items.length) {
    return (
      <section className="results empty">
        <p>Generated images land here.</p>
      </section>
    );
  }
  return (
    <section className="results">
      <header>
        <h2>Results <span className="count">{items.filter((i) => i.status === 'done').length}/{items.length}</span></h2>
        <button className="ghost sm" onClick={onClear}>Clear</button>
      </header>
      <div className="grid">
        {items.map((it) => (
          <figure key={it.id} className={`card ${it.status}`}>
            <div className="thumb">
              {it.status === 'done' && it.url && <img src={it.url} alt={it.title} loading="lazy" />}
              {it.status === 'pending' && <div className="spinner" aria-label="Generating" />}
              {it.status === 'error' && <p className="err">{it.error}</p>}
            </div>
            <figcaption>
              <div>
                <strong>{it.title}</strong>
                <small>{it.detail}</small>
              </div>
              {it.status === 'done' && it.blob && (
                <div className="actions">
                  <button className="ghost sm" title="Download" onClick={() => download(it.blob!, `moss-${it.title.replace(/\W+/g, '-').toLowerCase()}-${it.id}.png`)}>↓</button>
                  <button className="ghost sm" title="Use as new source photo" onClick={() => onUseAsSource(it)}>↺</button>
                </div>
              )}
            </figcaption>
            {it.prompt && (
              <details>
                <summary>prompt</summary>
                <pre>{prettyPrompt(it.prompt)}</pre>
              </details>
            )}
          </figure>
        ))}
      </div>
    </section>
  );
}

function prettyPrompt(p: string) {
  try {
    return JSON.stringify(JSON.parse(p), null, 2);
  } catch {
    return p;
  }
}
