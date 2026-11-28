import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Box, BoxLabel, ResultItem, Subject } from './lib/types';
import { useSettings } from './lib/settings';
import { comfyProvider, probeComfy } from './lib/comfy';
import { falProvider } from './lib/fal';
import { demoProvider } from './lib/demo';
import { defaultHeadline, presetsFor } from './lib/presets';
import { normalizePhoto, makeSample } from './lib/image';
import { runLayout, runPresets, runRegional, type Photo } from './lib/pipelines';
import { Uploader } from './components/Uploader';
import { EditCanvas, boxColor } from './components/EditCanvas';
import { Results } from './components/Results';
import { SettingsDialog } from './components/SettingsDialog';

type Mode = 'presets' | 'edit';
type Strategy = 'regional' | 'layout';

const SUBJECTS: { id: Subject; label: string }[] = [
  { id: 'product', label: 'Product' },
  { id: 'place', label: 'Place' },
  { id: 'person', label: 'Person' },
];

export function App() {
  const [settings, setSettings] = useSettings();
  const provider = useMemo(
    () => (settings.provider === 'comfy' ? comfyProvider(settings.comfy) : settings.provider === 'fal' ? falProvider(settings.fal) : demoProvider),
    [settings],
  );

  const [photo, setPhoto] = useState<Photo | null>(null);
  const [subject, setSubject] = useState<Subject>('product');
  const [mode, setMode] = useState<Mode>('presets');
  const [picked, setPicked] = useState<string[]>(() => presetsFor('product').slice(0, 3).map((p) => p.id));
  const [variations, setVariations] = useState(1);
  const [description, setDescription] = useState('');
  const [headline, setHeadline] = useState('');
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [selBox, setSelBox] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<Strategy>('regional');
  const [caption, setCaption] = useState('');
  const [useRef_, setUseRef] = useState(true);
  const [layoutCount, setLayoutCount] = useState(1);
  const [results, setResults] = useState<ResultItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const presets = presetsFor(subject);

  const loadPhoto = useCallback(async (file: Blob) => {
    try {
      const n = await normalizePhoto(file);
      setPhoto((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { ...n, url: URL.createObjectURL(n.blob) };
      });
      setBoxes([]);
      setSelBox(null);
    } catch (e) {
      setToast((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (f) loadPhoto(f);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [loadPhoto]);

  // keep the Edit-node capability in sync with the ComfyUI server
  const comfyUrl = settings.provider === 'comfy' ? settings.comfy.url : null;
  useEffect(() => {
    if (!comfyUrl) return;
    let live = true;
    probeComfy(comfyUrl)
      .then((r) => live && setSettings((s) => (s.comfy.editAvailable === r.edit ? s : { ...s, comfy: { ...s.comfy, editAvailable: r.edit } })))
      .catch((e) => live && setToast((e as Error).message));
    return () => {
      live = false;
    };
  }, [comfyUrl, setSettings]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const changeSubject = (s: Subject) => {
    setSubject(s);
    setPicked(presetsFor(s).slice(0, 3).map((p) => p.id));
  };

  const emit = useCallback((it: ResultItem) => {
    setResults((rs) => {
      const i = rs.findIndex((r) => r.id === it.id);
      if (i < 0) return [it, ...rs];
      const c = [...rs];
      c[i] = it;
      return c;
    });
  }, []);

  const go = async (fn: (signal: AbortSignal) => Promise<void>) => {
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    try {
      await fn(ac.signal);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setToast((e as Error).message);
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const generatePresets = () =>
    photo &&
    go((signal) =>
      runPresets(
        {
          provider, photo, subject, description, headline, variations, megapixels: settings.megapixels,
          presets: presets.filter((p) => picked.includes(p.id)),
        },
        emit,
        signal,
      ),
    );

  const generateEdit = () =>
    photo &&
    go((signal) =>
      strategy === 'regional'
        ? runRegional({ provider, photo, boxes: boxes.filter((b) => b.prompt.trim() || b.text.trim()), megapixels: settings.megapixels, pad: 0.2 }, emit, signal)
        : runLayout({ provider, photo, boxes, caption, megapixels: settings.megapixels, useReference: useRef_, count: layoutCount }, emit, signal),
    );

  const updateBox = (id: string, p: Partial<Box>) => setBoxes((bs) => bs.map((b) => (b.id === id ? { ...b, ...p } : b)));
  const promptedBoxes = boxes.filter((b) => b.prompt.trim() || b.text.trim());
  const regionalBlocked = strategy === 'regional' && !provider.caps.reference;

  const editDisabledReason = !photo
    ? 'Add a photo'
    : !boxes.length
      ? 'Draw at least one box'
      : regionalBlocked
        ? 'Needs MOSS Image Edit'
        : strategy === 'regional' && !promptedBoxes.length
          ? 'Write a prompt for a box'
          : null;

  const total = picked.length * variations;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden><rect x="6" y="6" width="12" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2.5" /><rect x="14" y="14" width="12" height="12" rx="2" fill="currentColor" /></svg>
          <span>MOSS Studio</span>
        </div>
        <nav className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === 'presets'} className={mode === 'presets' ? 'on' : ''} onClick={() => setMode('presets')}>Presets</button>
          <button role="tab" aria-selected={mode === 'edit'} className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}>Edit Mode</button>
        </nav>
        <button className="backend" onClick={() => setShowSettings(true)} title="Backend settings">
          <i className={`dot ${settings.provider}`} />
          {provider.label}
          {provider.id === 'comfy' && <small>{provider.caps.reference ? 'edit ✓' : 't2i only'}</small>}
          <span className="gear">⚙</span>
        </button>
      </header>

      <main className="body">
        <aside className="side">
          <section className="panel">
            <h3>Subject</h3>
            <div className="seg">
              {SUBJECTS.map((s) => (
                <button key={s.id} className={subject === s.id ? 'on' : ''} onClick={() => changeSubject(s.id)}>{s.label}</button>
              ))}
            </div>
            {photo && <Uploader compact onFile={loadPhoto} onSample={async () => loadPhoto(await makeSample())} />}
            {!provider.caps.reference && (
              <label className="row">
                <span>Describe the {subject} <em>(backend can't see photos)</em></span>
                <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={subject === 'product' ? 'a green glass perfume bottle with a gold cap' : subject === 'place' ? 'a cobblestone street in Lisbon' : 'a woman in her 30s with curly red hair'} />
              </label>
            )}
          </section>

          {mode === 'presets' ? (
            <section className="panel grow">
              <h3>Styles <span className="muted">{picked.length} picked</span></h3>
              <div className="preset-grid">
                {presets.map((p) => {
                  const on = picked.includes(p.id);
                  return (
                    <button key={p.id} className={`preset${on ? ' on' : ''}`} onClick={() => setPicked((x) => (on ? x.filter((i) => i !== p.id) : [...x, p.id]))}>
                      <span className="ar" style={{ aspectRatio: `${p.aspect}` }} />
                      <strong>{p.name}</strong>
                      <small>{p.blurb}</small>
                      {p.post && <em className="badge">text</em>}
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
                {busy ? (
                  <button className="danger" onClick={() => abortRef.current?.abort()}>Stop</button>
                ) : (
                  <button className="primary" disabled={!photo || !picked.length} onClick={generatePresets}>
                    {photo ? `Generate ${total} image${total === 1 ? '' : 's'}` : 'Add a photo first'}
                  </button>
                )}
              </div>
            </section>
          ) : (
            <section className="panel grow">
              <h3>Edit strategy</h3>
              <div className="seg two">
                <button className={strategy === 'regional' ? 'on' : ''} onClick={() => setStrategy('regional')}>Regional edit</button>
                <button className={strategy === 'layout' ? 'on' : ''} onClick={() => setStrategy('layout')}>Layout recompose</button>
              </div>
              <p className="note">
                {strategy === 'regional'
                  ? 'Each box is regenerated from its own prompt with MOSS Image Edit and blended back — the rest of the photo is kept.'
                  : 'Boxes become a MOSS layout JSON: a brand-new image whose composition follows your boxes and captions.'}
              </p>
              {regionalBlocked && <p className="warn">Your backend has no MOSS Image Edit. Install it in ComfyUI, or switch to Layout recompose.</p>}
              {strategy === 'layout' && (
                <>
                  <label className="row">
                    <span>Whole-image caption</span>
                    <textarea rows={2} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="A sunlit editorial product photo on a marble counter" />
                  </label>
                  <div className="checks">
                    <label className={provider.caps.reference ? '' : 'disabled'}>
                      <input type="checkbox" checked={useRef_ && provider.caps.reference} disabled={!provider.caps.reference} onChange={(e) => setUseRef(e.target.checked)} />
                      Use photo as reference (experimental)
                    </label>
                  </div>
                  <label className="row">
                    <span>Variations · {layoutCount}</span>
                    <input type="range" min={1} max={4} value={layoutCount} onChange={(e) => setLayoutCount(+e.target.value)} />
                  </label>
                </>
              )}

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
                    {b.label === 'text' && (
                      <input value={b.text} placeholder="Exact text to render" onChange={(e) => updateBox(b.id, { text: e.target.value })} />
                    )}
                    <textarea
                      rows={2}
                      value={b.prompt}
                      placeholder={b.label === 'text' ? 'Style: bold white sans-serif with soft shadow' : 'e.g. replace with a bouquet of white tulips'}
                      onChange={(e) => updateBox(b.id, { prompt: e.target.value })}
                    />
                  </li>
                ))}
              </ol>
              <div className="cta">
                {busy ? (
                  <button className="danger" onClick={() => abortRef.current?.abort()}>Stop</button>
                ) : (
                  <button className="primary" disabled={!!editDisabledReason} onClick={generateEdit}>
                    {editDisabledReason ?? (strategy === 'regional' ? `Generate ${promptedBoxes.length} region${promptedBoxes.length === 1 ? '' : 's'}` : 'Generate layout')}
                  </button>
                )}
              </div>
            </section>
          )}
        </aside>

        <div className="stage">
          {!photo ? (
            <Uploader onFile={loadPhoto} onSample={async () => loadPhoto(await makeSample())} />
          ) : mode === 'edit' ? (
            <EditCanvas src={photo.url} aspect={photo.width / photo.height} boxes={boxes} selected={selBox} onChange={setBoxes} onSelect={setSelBox} />
          ) : (
            <div className="source">
              <img src={photo.url} alt="Source" />
              <span className="tag">Source · {photo.width}×{photo.height}</span>
            </div>
          )}
          <Results
            items={results}
            onClear={() => {
              results.forEach((r) => r.url && URL.revokeObjectURL(r.url));
              setResults([]);
            }}
            onUseAsSource={(it) => it.blob && loadPhoto(it.blob)}
          />
        </div>
      </main>

      {showSettings && <SettingsDialog settings={settings} onChange={setSettings} onClose={() => setShowSettings(false)} />}
      {toast && <div className="toast" role="alert" onClick={() => setToast(null)}>{toast}</div>}
    </div>
  );
}
