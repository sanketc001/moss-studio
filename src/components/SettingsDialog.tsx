import { useState } from 'react';
import type { Settings } from '../lib/settings';
import { DEFAULT_SETTINGS } from '../lib/settings';
import { probeComfy } from '../lib/comfy';
import type { ProviderId } from '../lib/types';

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
}

const PROVIDERS: { id: ProviderId; name: string; desc: string }[] = [
  { id: 'demo', name: 'Demo', desc: 'Offline mock — try every flow without a GPU.' },
  { id: 'comfy', name: 'ComfyUI (self-hosted)', desc: 'Your MOSS-Image + MOSS Image Edit models. Full features.' },
  { id: 'fal', name: 'fal.ai (hosted)', desc: 'MOSS-Image text-to-image + layout. No photo reference.' },
];

export function SettingsDialog({ settings, onChange, onClose }: Props) {
  const [probe, setProbe] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const c = settings.comfy;
  const setComfy = (p: Partial<Settings['comfy']>) => onChange({ ...settings, comfy: { ...c, ...p } });
  const setFal = (p: Partial<Settings['fal']>) => onChange({ ...settings, fal: { ...settings.fal, ...p } });

  const test = async () => {
    setProbing(true);
    setProbe(null);
    try {
      const r = await probeComfy(c.url);
      setComfy({ editAvailable: r.edit });
      setProbe(
        `✓ ComfyUI ${r.version} · Flux2 latent ${r.flux2 ? '✓' : '✗ (update ComfyUI)'} · MOSS layout node ${r.layout ? '✓' : '✗'} · MOSS Image Edit ${r.edit ? '✓ photo edits enabled' : '✗ install ComfyUI-Moss-Image-Edit for photo-based edits'}`,
      );
    } catch (e) {
      setProbe(`✗ ${(e as Error).message}`);
    } finally {
      setProbing(false);
    }
  };

  const origin = typeof location !== 'undefined' ? location.origin : '*';

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Backend</h2>
          <button className="ghost sm" onClick={onClose}>✕</button>
        </header>

        <div className="provider-list">
          {PROVIDERS.map((p) => (
            <label key={p.id} className={`provider${settings.provider === p.id ? ' on' : ''}`}>
              <input type="radio" name="provider" checked={settings.provider === p.id} onChange={() => onChange({ ...settings, provider: p.id })} />
              <strong>{p.name}</strong>
              <span>{p.desc}</span>
            </label>
          ))}
        </div>

        {settings.provider === 'comfy' && (
          <section className="fields">
            <label className="row">
              <span>Server URL</span>
              <div className="inline">
                <input value={c.url} onChange={(e) => setComfy({ url: e.target.value })} />
                <button className="primary sm" onClick={test} disabled={probing}>{probing ? 'Testing…' : 'Test connection'}</button>
              </div>
            </label>
            {probe && <p className={`probe ${probe.startsWith('✓') ? 'ok' : 'bad'}`}>{probe}</p>}
            <p className="note">
              Start ComfyUI with <code>--enable-cors-header "{origin}"</code> so this page can call it. Chrome may ask to allow
              local network access — accept it.
            </p>
            <div className="two">
              <label className="row"><span>Diffusion model</span><input value={c.unet} onChange={(e) => setComfy({ unet: e.target.value })} /></label>
              <label className="row"><span>Text encoder</span><input value={c.clip} onChange={(e) => setComfy({ clip: e.target.value })} /></label>
              <label className="row"><span>VAE</span><input value={c.vae} onChange={(e) => setComfy({ vae: e.target.value })} /></label>
              <label className="row"><span>Edit model patch</span><input value={c.patch} onChange={(e) => setComfy({ patch: e.target.value })} /></label>
              <label className="row"><span>Steps (t2i)</span><input type="number" min={1} max={100} value={c.steps} onChange={(e) => setComfy({ steps: +e.target.value })} /></label>
              <label className="row"><span>CFG (t2i)</span><input type="number" step={0.1} value={c.cfg} onChange={(e) => setComfy({ cfg: +e.target.value })} /></label>
              <label className="row"><span>Steps (edit)</span><input type="number" min={1} max={100} value={c.editSteps} onChange={(e) => setComfy({ editSteps: +e.target.value })} /></label>
              <label className="row"><span>CFG (edit)</span><input type="number" step={0.1} value={c.editCfg} onChange={(e) => setComfy({ editCfg: +e.target.value })} /></label>
            </div>
            <label className="row"><span>Negative prompt (t2i)</span><input value={c.negative} onChange={(e) => setComfy({ negative: e.target.value })} /></label>
            <div className="checks">
              <label><input type="checkbox" checked={c.skipLayerGuidance} onChange={(e) => setComfy({ skipLayerGuidance: e.target.checked })} /> Skip-layer guidance (layer 22)</label>
              <label><input type="checkbox" checked={c.editAvailable} onChange={(e) => setComfy({ editAvailable: e.target.checked })} /> MOSS Image Edit installed</label>
            </div>
            <button className="ghost sm" onClick={() => setComfy({ ...DEFAULT_SETTINGS.comfy, url: c.url })}>Reset model defaults</button>
          </section>
        )}

        {settings.provider === 'fal' && (
          <section className="fields">
            <label className="row">
              <span>fal.ai API key</span>
              <input type="password" autoComplete="off" value={settings.fal.key} onChange={(e) => setFal({ key: e.target.value })} placeholder="key_id:key_secret" />
            </label>
            <p className="note">Stored only in this browser's localStorage and sent only to fal.run. Use a key you can revoke.</p>
            <div className="two">
              <label className="row"><span>Steps</span><input type="number" min={1} max={100} value={settings.fal.steps} onChange={(e) => setFal({ steps: +e.target.value })} /></label>
              <label className="row"><span>Guidance</span><input type="number" step={0.1} value={settings.fal.cfg} onChange={(e) => setFal({ cfg: +e.target.value })} /></label>
            </div>
          </section>
        )}

        <section className="fields">
          <label className="row">
            <span>Output size · {settings.megapixels.toFixed(1)} MP</span>
            <input type="range" min={0.5} max={2} step={0.25} value={settings.megapixels} onChange={(e) => onChange({ ...settings, megapixels: +e.target.value })} />
          </label>
        </section>
      </div>
    </div>
  );
}
