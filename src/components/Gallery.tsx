import { useMemo, useRef, useState } from 'react';
import type { GalleryState } from '../lib/gallery';

interface Props {
  gallery: GalleryState;
  onOpen: (ids: string[], index: number) => void;
  onImport: (files: File[]) => void;
}

type Filter = 'all' | 'preset' | 'edit';

export function Gallery({ gallery, onOpen, onImport }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [subject, setSubject] = useState<'all' | 'product' | 'place' | 'person'>('all');
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return gallery.items.filter(
      (x) =>
        (filter === 'all' || x.meta.mode === filter) &&
        (subject === 'all' || x.meta.subject === subject) &&
        (!t || `${x.title} ${x.detail} ${x.meta.request.prompt}`.toLowerCase().includes(t)),
    );
  }, [gallery.items, q, filter, subject]);

  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const del = async () => {
    if (!sel.size || !confirm(`Delete ${sel.size} image(s) from this browser's gallery?`)) return;
    await gallery.remove([...sel]);
    setSel(new Set());
    setSelecting(false);
  };

  return (
    <section className="gallery">
      <header className="gallery-bar">
        <h2>Gallery <span className="count">{shown.length}{shown.length !== gallery.items.length && ` / ${gallery.items.length}`}</span></h2>
        <input type="search" placeholder="Search prompts, styles…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search gallery" />
        <div className="seg compact">
          {(['all', 'preset', 'edit'] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'preset' ? 'Styles' : 'Edits'}</button>
          ))}
        </div>
        <select value={subject} onChange={(e) => setSubject(e.target.value as typeof subject)} aria-label="Subject filter">
          <option value="all">All subjects</option>
          <option value="product">Product</option>
          <option value="place">Place</option>
          <option value="person">Person</option>
        </select>
        {selecting ? (
          <>
            <button className="ghost sm" onClick={() => setSel(new Set(shown.map((x) => x.id)))}>Select all</button>
            <button className="ghost sm danger-text" disabled={!sel.size} onClick={del}>Delete {sel.size || ''}</button>
            <button className="ghost sm" onClick={() => { setSelecting(false); setSel(new Set()); }}>Done</button>
          </>
        ) : (
          <>
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onImport([...(e.target.files ?? [])]); e.target.value = ''; }} />
            <button className="ghost sm" onClick={() => fileRef.current?.click()} title="Add images (or drop them on this page)">Import</button>
            <button className="ghost sm" disabled={!gallery.items.length} onClick={() => setSelecting(true)}>Select</button>
          </>
        )}
      </header>
      {gallery.error && <p className="warn">{gallery.error}</p>}
      {gallery.ready && !gallery.items.length && (
        <div className="results empty">
          <p>Everything you generate is saved here, in this browser. Drop images on this page (or use Import) to add them; drop one on Styles / Edit Mode to restore its settings.</p>
        </div>
      )}
      <div className="tiles">
        {shown.map((x, i) => (
          <button
            key={x.id}
            className={`tile${sel.has(x.id) ? ' sel' : ''}`}
            onClick={() => (selecting ? toggle(x.id) : onOpen(shown.map((s) => s.id), i))}
            title={x.meta.request.prompt.slice(0, 200)}
          >
            <img src={x.thumbUrl} alt={x.title} loading="lazy" />
            <span className="tile-cap">
              <strong>{x.title}</strong>
              <small>{x.width}×{x.height} · {new Date(x.createdAt).toLocaleDateString()}</small>
            </span>
            {selecting && <i className="tick">{sel.has(x.id) ? '✓' : ''}</i>}
          </button>
        ))}
      </div>
    </section>
  );
}
