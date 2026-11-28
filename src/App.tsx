import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Box, BoxLabel, ResultItem, Subject } from './lib/types';
import { useSettings } from './lib/settings';
import { comfyProvider, probeComfy } from './lib/comfy';
import { falProvider } from './lib/fal';
import { demoProvider } from './lib/demo';
import { defaultHeadline, presetsFor } from './lib/presets';
import { loadSample, normalizePhoto } from './lib/image';
import { planEdit, planPresets, type Job, type MetaBase, type Photo } from './lib/pipelines';
import { useJobQueue } from './lib/queue';
import { importImage, readImageInfo, sha256Hex, type EditStrategy, type GenMeta } from './lib/meta';
import { findByWatermark, getGalleryBlob, getSource, saveSource, saveToGallery, useGallery } from './lib/gallery';
import { ASPECTS, RESOLUTIONS, outputSize } from './lib/size';
import { Uploader } from './components/Uploader';
import { EditCanvas, boxColor } from './components/EditCanvas';
import { Results } from './components/Results';
import { SettingsDialog } from './components/SettingsDialog';
import { Gallery } from './components/Gallery';
import { Viewer, type ViewItem } from './components/Viewer';

type Mode = 'presets' | 'edit' | 'gallery';

const SUBJECTS: { id: Subject; label: string }[] = [
  { id: 'product', label: 'Product' },
  { id: 'place', label: 'Place' },
  { id: 'person', label: 'Person' },
];

interface Toast {
  msg: string;
  kind: 'error' | 'info';
  action?: { label: string; run: () => void };
}

const BASE = import.meta.env.BASE_URL;

export function App() {
  const [settings, setSettings] = useSettings();
  const provider = useMemo(
    () => (settings.provider === 'comfy' ? comfyProvider(settings.comfy) : settings.provider === 'fal' ? falProvider(settings.fal) : demoProvider),
    [settings],
  );
  const gallery = useGallery();

  const [photo, setPhoto] = useState<Photo | null>(null);
  const [subject, setSubject] = useState<Subject>('product');
  const [mode, setMode] = useState<Mode>('presets');
  const [picked, setPicked] = useState<string[]>(() => presetsFor('product').slice(0, 3).map((p) => p.id));
  const [variations, setVariations] = useState(1);
  const [description, setDescription] = useState('');
  const [headline, setHeadline] = useState('');
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [selBox, setSelBox] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<EditStrategy>('edit');
  const [caption, setCaption] = useState('');
  const [editCount, setEditCount] = useState(1);
  const [lockOutside, setLockOutside] = useState(true);
  const [seed, setSeed] = useState<number | null>(null);
  const [results, setResults] = useState<ResultItem[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [viewer, setViewer] = useState<{ items: ViewItem[]; index: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const savedSources = useRef(new Set<string>());

  const presets = presetsFor(subject);
  const fail = useCallback((e: unknown) => setToast({ msg: (e as Error).message ?? String(e), kind: 'error' }), []);

  const loadPhoto = useCallback(
    async (file: Blob, keepBoxes = false) => {
      try {
        const n = await normalizePhoto(file);
        const id = await sha256Hex(n.blob);
        setPhoto((old) => {
          if (old) URL.revokeObjectURL(old.url);
          return { ...n, id, url: URL.createObjectURL(n.blob) };
        });
        if (!keepBoxes) {
          setBoxes([]);
          setSelBox(null);
        }
      } catch (e) {
        fail(e);
      }
    },
    [fail],
  );

  const removePhoto = () => {
    setPhoto((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return null;
    });
    setBoxes([]);
    setSelBox(null);
  };

  /** Put every setting stored in an image's metadata back into the UI. */
  const restore = useCallback(
    async (m: GenMeta, file?: Blob) => {
      setSubject(m.subject);
      setMode(m.mode === 'preset' ? 'presets' : 'edit');
      if (m.preset) setPicked([m.preset.id]);
      setVariations(1);
      setEditCount(1);
      setHeadline(m.headline ?? '');
      setDescription(m.description ?? '');
      if (m.edit) {
        setStrategy(m.edit.strategy);
        setCaption(m.edit.caption);
        setBoxes(m.edit.boxes);
        setLockOutside(m.edit.lockOutside ?? true);
        setSelBox(null);
      }
      setSeed(m.request.seed);
      setSettings((s) => ({
        ...s,
        provider: m.backend.provider,
        aspect: m.output.aspect,
        megapixels: m.output.megapixels,
        comfy: { ...s.comfy, ...m.backend.comfy },
        fal: { ...s.fal, ...m.backend.fal },
      }));
      setViewer(null);
      let note = '';
      if (m.sourceId) {
        const src = await getSource(m.sourceId).catch(() => undefined);
        if (src) await loadPhoto(src, true);
        else if (m.request.reference) note = ' Source photo isn’t in this browser — add it to regenerate.';
      }
      setToast({
        kind: 'info',
        msg: `Restored ${m.mode === 'preset' ? `“${m.preset?.name}”` : 'edit'} settings · seed ${m.request.seed} · ${m.request.width}×${m.request.height}.${note}`,
        action: file ? { label: 'Use as photo instead', run: () => loadPhoto(file, true) } : undefined,
      });
    },
    [loadPhoto, setSettings],
  );

  /** A dropped/pasted image: restore settings if it is one of ours, otherwise use it as the photo. */
  const ingest = useCallback(
    async (f: Blob) => {
      const info = await readImageInfo(f).catch(() => ({}) as Awaited<ReturnType<typeof readImageInfo>>);
      let meta = info.meta;
      if (!meta && info.wm !== undefined) meta = (await findByWatermark(info.wm).catch(() => undefined))?.meta;
      if (meta) return restore(meta, f);
      await loadPhoto(f);
      if (info.wm !== undefined)
        setToast({ kind: 'info', msg: `MOSS Studio watermark #${info.wm.toString(16)} found, but its settings aren’t in this browser’s gallery — loaded as a photo.` });
    },
    [loadPhoto, restore],
  );

  /** Add files to the gallery as-is (settings kept when the image has them). */
  const importFiles = useCallback(
    async (files: File[]) => {
      let ok = 0;
      for (const f of files.filter((x) => x.type.startsWith('image/'))) {
        try {
          const { blob, meta, title } = await importImage(f, f.name, { subject });
          const id = `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
          gallery.add(await saveToGallery({ id, title, detail: `${meta.request.width}×${meta.request.height} · imported`, blob, meta }));
          ok++;
        } catch (e) {
          fail(new Error(`${f.name}: ${(e as Error).message}`));
        }
      }
      if (ok) setToast({ kind: 'info', msg: `Imported ${ok} image${ok === 1 ? '' : 's'} into the gallery.` });
    },
    [subject, gallery.add, fail],
  );
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (f) ingest(f);
    };
    let depth = 0;
    const files = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const enter = (e: DragEvent) => files(e) && (depth++, setDragging(true));
    const leave = (e: DragEvent) => files(e) && --depth <= 0 && ((depth = 0), setDragging(false));
    const over = (e: DragEvent) => files(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const all = [...(e.dataTransfer?.files ?? [])].filter((x) => x.type.startsWith('image/'));
      // on the Gallery tab drops are imports; elsewhere: restore settings or load as photo
      if (modeRef.current === 'gallery') importFiles(all);
      else if (all[0]) ingest(all[0]);
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [ingest, importFiles]);

  // keep the Edit-node capability in sync with the ComfyUI server
  const comfyUrl = settings.provider === 'comfy' ? settings.comfy.url : null;
  useEffect(() => {
    if (!comfyUrl) return;
    let live = true;
    probeComfy(comfyUrl)
      .then((r) => live && setSettings((s) => (s.comfy.editAvailable === r.edit ? s : { ...s, comfy: { ...s.comfy, editAvailable: r.edit } })))
      .catch((e) => live && fail(e));
    return () => {
      live = false;
    };
  }, [comfyUrl, setSettings, fail]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.action ? 9000 : 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const changeSubject = (s: Subject) => {
    setSubject(s);
    setPicked(presetsFor(s).slice(0, 3).map((p) => p.id));
  };

  const emit = useCallback(
    (it: ResultItem) => {
      setResults((rs) => {
        const i = rs.findIndex((r) => r.id === it.id);
        if (i < 0) return [it, ...rs];
        const c = [...rs];
        c[i] = it;
        return c;
      });
      if (it.status === 'done' && it.blob && it.meta)
        saveToGallery({ id: it.id, title: it.title, detail: it.detail, blob: it.blob, meta: it.meta })
          .then(gallery.add)
          .catch((e) => fail(new Error(`Couldn’t save to gallery: ${(e as Error).message}`)));
    },
    [gallery.add, fail],
  );
  const queue = useJobQueue(emit);

  const metaBase = (): MetaBase => ({
    subject,
    sourceId: photo?.id,
    output: { aspect: settings.aspect, megapixels: settings.megapixels },
    backend: {
      provider: settings.provider,
      ...(settings.provider === 'comfy' && {
        comfy: (({ unet, clip, vae, patch, steps, cfg, editSteps, editCfg, skipLayerGuidance, referenceMaxEdge, negative }) => ({
          unet, clip, vae, patch, steps, cfg, editSteps, editCfg, skipLayerGuidance, referenceMaxEdge, negative,
        }))(settings.comfy),
      }),
      ...(settings.provider === 'fal' && { fal: { steps: settings.fal.steps, cfg: settings.fal.cfg } }),
    },
  });

  /** Add jobs to the queue; settings and photo are captured now, so you can keep editing. */
  const submit = async (plan: () => Job[] | Promise<Job[]>) => {
    if (photo && !savedSources.current.has(photo.id)) {
      savedSources.current.add(photo.id);
      saveSource(photo.id, photo.blob).catch(() => savedSources.current.delete(photo.id));
    }
    try {
      queue.enqueue(await plan());
    } catch (e) {
      fail(e);
    }
  };

  const common = () => ({
    provider, photo, aspect: settings.aspect, megapixels: settings.megapixels, seed: seed ?? undefined, meta: metaBase(),
  });

  const generatePresets = () =>
    photo && submit(() => planPresets({ ...common(), subject, description, headline, variations, presets: presets.filter((p) => picked.includes(p.id)) }));

  const generateEdit = () =>
    photo && submit(() => planEdit({ ...common(), strategy, boxes, caption, count: editCount, lockOutside: strategy === 'edit' || lockOutside }));

  const busyNote = queue.counts.running + queue.counts.queued > 0 ? ' · add to queue' : '';

  const updateBox = (id: string, p: Partial<Box>) => setBoxes((bs) => bs.map((b) => (b.id === id ? { ...b, ...p } : b)));
  const promptedBoxes = boxes.filter((b) => b.prompt.trim() || b.text.trim());
  const editBlocked = strategy === 'edit' && !provider.caps.reference;
  const canLockLayout = !!(provider.caps.inpaint || provider.caps.reference);
  const layoutInPhoto = lockOutside && canLockLayout;

  const editDisabledReason = !photo
    ? 'Add a photo'
    : !boxes.length
      ? 'Draw at least one box'
      : editBlocked
        ? 'Needs MOSS Image Edit'
        : !promptedBoxes.length
          ? 'Write a prompt for a box'
          : null;

  const total = picked.length * variations;
  const photoAspect = photo ? photo.width / photo.height : null;
  const editKeepsShape = mode === 'edit' && (strategy === 'edit' || layoutInPhoto);
  const sizeLabel =
    mode === 'presets' && settings.aspect === 'style'
      ? 'size varies by style'
      : (({ width, height }) => `${width}×${height} px`)(outputSize(settings.aspect === 'style' || editKeepsShape ? 'match' : settings.aspect, settings.megapixels, photoAspect, 1));

  const openResults = (it: ResultItem) => {
    const done = results.filter((r) => r.status === 'done' && r.blob);
    setViewer({
      items: done.map((r) => ({ id: r.id, title: r.title, detail: r.detail, thumbUrl: r.url, meta: r.meta, getBlob: async () => r.blob })),
      index: Math.max(0, done.findIndex((r) => r.id === it.id)),
    });
  };

  const openGallery = (ids: string[], index: number) => {
    const byId = new Map(gallery.items.map((x) => [x.id, x]));
    setViewer({
      items: ids.map((id) => byId.get(id)!).filter(Boolean).map((x) => ({
        id: x.id, title: x.title, detail: x.detail, thumbUrl: x.thumbUrl, meta: x.meta, getBlob: () => getGalleryBlob(x.id),
      })),
      index,
    });
  };

  const deleteFromViewer = async (id: string) => {
    await gallery.remove([id]);
    setViewer((v) => {
      if (!v) return v;
      const items = v.items.filter((x) => x.id !== id);
      return items.length ? { items, index: Math.min(v.index, items.length - 1) } : null;
    });
  };


  const outputPanel = (
    <section className="panel">
      <h3>Output <span className="muted">{sizeLabel}</span></h3>
      <div className="two">
        <label className="row">
          <span>Aspect ratio</span>
          <select value={editKeepsShape ? 'match' : settings.aspect} disabled={editKeepsShape} title={editKeepsShape ? 'Edits keep the photo’s shape' : undefined} onChange={(e) => setSettings((s) => ({ ...s, aspect: e.target.value as typeof s.aspect }))}>
            {ASPECTS.filter((a) => mode === 'presets' || a.id !== 'style').map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </label>
        <label className="row">
          <span>Resolution</span>
          <select value={settings.megapixels} onChange={(e) => setSettings((s) => ({ ...s, megapixels: +e.target.value }))}>
            {RESOLUTIONS.map((r) => <option key={r} value={r}>{r} MP</option>)}
          </select>
        </label>
      </div>
      <div className="row">
        <span>Seed</span>
        <div className="inline">
          <select value={seed === null ? 'random' : 'fixed'} onChange={(e) => setSeed(e.target.value === 'random' ? null : Math.floor(Math.random() * 2 ** 31))} aria-label="Seed mode">
            <option value="random">Random</option>
            <option value="fixed">Fixed</option>
          </select>
          {seed !== null && <input type="number" value={seed} min={0} onChange={(e) => setSeed(Math.max(0, Math.floor(+e.target.value || 0)))} aria-label="Seed" />}
        </div>
      </div>
    </section>
  );

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden><rect x="6" y="6" width="12" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2.5" /><rect x="14" y="14" width="12" height="12" rx="2" fill="currentColor" /></svg>
          <span>MOSS Studio</span>
        </div>
        <nav className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === 'presets'} className={mode === 'presets' ? 'on' : ''} onClick={() => setMode('presets')}>Styles</button>
          <button role="tab" aria-selected={mode === 'edit'} className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}>Edit Mode</button>
          <button role="tab" aria-selected={mode === 'gallery'} className={mode === 'gallery' ? 'on' : ''} onClick={() => setMode('gallery')}>
            Gallery{gallery.items.length > 0 && <small> {gallery.items.length}</small>}
          </button>
        </nav>
        {queue.counts.running + queue.counts.queued > 0 && (
          <div className="qpill" role="status">
            <i className="spin-dot" />
            {queue.counts.running} running{queue.counts.queued ? ` · ${queue.counts.queued} queued` : ''}
            <button className="link" onClick={queue.cancelAll}>Cancel all</button>
          </div>
        )}
        <button className="backend" onClick={() => setShowSettings(true)} title="Backend settings">
          <i className={`dot ${settings.provider}`} />
          {provider.label}
          {provider.id === 'comfy' && <small>{provider.caps.reference ? 'edit ✓' : 't2i only'}</small>}
          <span className="gear">⚙</span>
        </button>
      </header>

      {mode === 'gallery' ? (
        <main className="gallery-page">
          <Gallery gallery={gallery} onOpen={openGallery} onImport={importFiles} />
        </main>
      ) : (
        <main className="body">
          <aside className="side">
            <section className="panel">
              <h3>Subject</h3>
              <div className="seg">
                {SUBJECTS.map((s) => (
                  <button key={s.id} className={subject === s.id ? 'on' : ''} onClick={() => changeSubject(s.id)}>{s.label}</button>
                ))}
              </div>
              {(mode === 'presets' || !provider.caps.reference) && (
                <label className="row">
                  <span>
                    What is the {subject}?{' '}
                    <em>{provider.caps.reference ? (subject === 'person' ? '(optional)' : '(recommended: keeps styles from turning it into something else)') : '(required: backend can’t see photos)'}</em>
                  </span>
                  <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={subject === 'product' ? 'e.g. black Jio keypad phone, white ceramic mug' : subject === 'place' ? 'a cobblestone street in Lisbon' : 'a man in his 20s with curly dark hair'} />
                </label>
              )}
            </section>

            {outputPanel}

            {mode === 'presets' ? (
              <section className="panel grow">
                <h3>Styles <span className="muted">{picked.length} picked</span></h3>
                <div className="preset-grid">
                  {presets.map((p) => {
                    const on = picked.includes(p.id);
                    return (
                      <button key={p.id} className={`preset${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setPicked((x) => (on ? x.filter((i) => i !== p.id) : [...x, p.id]))}>
                        <span className="pthumb">
                          <img src={`${BASE}presets/${subject}/${p.id}.webp`} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
                          {on && <i className="check">✓</i>}
                          {p.post && <em className="badge">text</em>}
                        </span>
                        <strong>{p.name}</strong>
                        <small>{p.blurb}</small>
                      </button>
                    );
                  })}
                </div>
                {presets.some((p) => p.post && picked.includes(p.id)) && (
                  <label className="row">
                    <span>Post headline</span>
                    <input value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder={defaultHeadline(subject)} maxLength={40} />
                  </label>
                )}
                <label className="row">
                  <span>Variations per style · {variations}</span>
                  <input type="range" min={1} max={4} value={variations} onChange={(e) => setVariations(+e.target.value)} />
                </label>
                <div className="cta">
                  <button className="primary" disabled={!photo || !picked.length} onClick={generatePresets}>
                    {photo ? `Generate ${total} image${total === 1 ? '' : 's'}${busyNote}` : 'Add a photo first'}
                  </button>
                </div>
              </section>
            ) : (
              <section className="panel grow">
                <h3>Edit strategy</h3>
                <div className="seg two">
                  <button className={strategy === 'edit' ? 'on' : ''} onClick={() => setStrategy('edit')}>Guided edit</button>
                  <button className={strategy === 'layout' ? 'on' : ''} onClick={() => setStrategy('layout')}>Layout</button>
                </div>
                <p className="note">
                  {strategy === 'edit'
                    ? 'MOSS Image Edit re-generates only the boxes (soft edges), guided by each box prompt and the whole photo. Good for objects, accessories and clothing.'
                    : layoutInPhoto
                      ? 'Each box becomes a MOSS layout item painted into your photo at its exact position; the rest stays. Most exact placement; great for text and signs. No Edit node needed.'
                      : 'Boxes become a MOSS layout JSON for a brand-new image whose composition follows your boxes.'}
                </p>
                {strategy === 'layout' && (
                  <div className="seg two">
                    <button className={layoutInPhoto ? 'on' : ''} disabled={!canLockLayout} onClick={() => setLockOutside(true)}>Into my photo</button>
                    <button className={!layoutInPhoto ? 'on' : ''} onClick={() => setLockOutside(false)}>New image</button>
                  </div>
                )}
                {editBlocked && <p className="warn">Your backend has no MOSS Image Edit. Install it in ComfyUI, or use Layout → Into my photo.</p>}
                <label className="row">
                  <span>{strategy === 'edit' ? 'Overall instruction (optional)' : 'Whole-image caption'}</span>
                  <textarea rows={2} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={strategy === 'edit' ? 'e.g. Make it a cozy morning breakfast scene' : 'A sunlit editorial product photo on a marble counter'} />
                </label>
                <label className="row">
                  <span>Variations · {editCount}</span>
                  <input type="range" min={1} max={4} value={editCount} onChange={(e) => setEditCount(+e.target.value)} />
                </label>

                <h3>Boxes <span className="muted">{boxes.length}</span></h3>
                {!boxes.length && <p className="muted small">Draw boxes on the photo, then describe what each should become.</p>}
                <ol className="box-list">
                  {boxes.map((b, i) => (
                    <li key={b.id} className={b.id === selBox ? 'sel' : ''} style={{ ['--c' as string]: boxColor(i) }} onClick={() => setSelBox(b.id)}>
                      <div className="box-head">
                        <span className="num">{i + 1}</span>
                        <select value={b.label} onChange={(e) => updateBox(b.id, { label: e.target.value as BoxLabel })}>
                          <option value="object">Object</option>
                          <option value="character">Character</option>
                          <option value="text">Text</option>
                        </select>
                        <button className="ghost sm" title="Delete box" onClick={(e) => { e.stopPropagation(); setBoxes((bs) => bs.filter((x) => x.id !== b.id)); }}>✕</button>
                      </div>
                      {b.label === 'text' && <input value={b.text} placeholder="Exact text to render" onChange={(e) => updateBox(b.id, { text: e.target.value })} />}
                      <textarea
                        rows={2}
                        value={b.prompt}
                        placeholder={b.label === 'text' ? 'Style: bold white sans-serif with soft shadow' : 'e.g. a bouquet of white tulips in a glass vase'}
                        onChange={(e) => updateBox(b.id, { prompt: e.target.value })}
                      />
                    </li>
                  ))}
                </ol>
                <div className="cta">
                  <button className="primary" disabled={!!editDisabledReason} onClick={generateEdit}>
                    {editDisabledReason ?? `Generate ${editCount > 1 ? `${editCount} ` : ''}${strategy === 'edit' ? 'edit' : 'layout'}${editCount > 1 ? 's' : ''}${busyNote}`}
                  </button>
                </div>
              </section>
            )}
          </aside>

          <div className="stage">
            {!photo ? (
              <Uploader dragging={dragging} subject={subject} onFile={ingest} onSample={() => loadSample(subject).then((b) => loadPhoto(b)).catch(fail)} />
            ) : (
              <div className="source-wrap">
                {mode === 'edit' ? (
                  <EditCanvas src={photo.url} aspect={photo.width / photo.height} boxes={boxes} selected={selBox} onChange={setBoxes} onSelect={setSelBox} />
                ) : (
                  <div className="source">
                    <img src={photo.url} alt="Source" />
                  </div>
                )}
                <div className="source-bar">
                  <span className="tag">Source · {photo.width}×{photo.height}</span>
                  <Uploader compact subject={subject} onFile={ingest} onSample={() => loadSample(subject).then((b) => loadPhoto(b)).catch(fail)} />
                  <button className="ghost sm" onClick={removePhoto} title="Unload the source photo">✕ Remove photo</button>
                </div>
              </div>
            )}
            <Results
              items={results}
              counts={queue.counts}
              onOpen={openResults}
              onCancel={queue.cancel}
              onCancelAll={queue.cancelAll}
              onRetry={(it) => queue.retry(it.id, it.status !== 'done')}
              onRemove={(it) => {
                if (it.url) URL.revokeObjectURL(it.url);
                queue.forget(it.id);
                setResults((rs) => rs.filter((r) => r.id !== it.id));
              }}
              onClear={() => {
                // keep anything still queued or running
                const keep = results.filter((r) => r.status === 'queued' || r.status === 'pending');
                results.filter((r) => !keep.includes(r)).forEach((r) => {
                  if (r.url) URL.revokeObjectURL(r.url);
                  queue.forget(r.id);
                });
                setResults(keep);
              }}
              onUseAsSource={(it) => it.blob && loadPhoto(it.blob)}
            />
          </div>
        </main>
      )}

      {dragging && (
        <div className="drop-overlay" aria-hidden>
          <div>
            <strong>Drop to load</strong>
            <span>{mode === 'gallery' ? 'Images are added to the gallery (settings inside are kept)' : 'A photo becomes the source · a MOSS Studio image restores all its settings'}</span>
          </div>
        </div>
      )}
      {viewer && (
        <Viewer
          items={viewer.items}
          index={viewer.index}
          onIndex={(index) => setViewer((v) => v && { ...v, index })}
          onClose={() => setViewer(null)}
          onUseAsSource={(b) => {
            setViewer(null);
            if (mode === 'gallery') setMode('edit');
            loadPhoto(b);
          }}
          onRestore={(m) => restore(m)}
          onDelete={mode === 'gallery' ? deleteFromViewer : undefined}
        />
      )}
      {showSettings && <SettingsDialog settings={settings} onChange={setSettings} onClose={() => setShowSettings(false)} />}
      {toast && (
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          <span onClick={() => setToast(null)}>{toast.msg}</span>
          {toast.action && (
            <button className="ghost sm" onClick={() => { toast.action!.run(); setToast(null); }}>{toast.action.label}</button>
          )}
        </div>
      )}
    </div>
  );
}
