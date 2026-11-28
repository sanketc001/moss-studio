import { useEffect, useRef, useState } from 'react';
import type { Box } from '../lib/types';

export const BOX_COLORS = ['#b8f15a', '#5ad8f1', '#f15ab8', '#f1c45a', '#a98bff', '#ff8b6b'];
export const boxColor = (i: number) => BOX_COLORS[i % BOX_COLORS.length];

type Corner = 'nw' | 'ne' | 'sw' | 'se';
interface Drag {
  kind: 'new' | 'move' | 'resize';
  id: string;
  corner?: Corner;
  sx: number;
  sy: number;
  orig: Box;
}

interface Props {
  src: string;
  aspect: number;
  boxes: Box[];
  selected: string | null;
  onChange: (boxes: Box[]) => void;
  onSelect: (id: string | null) => void;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const MIN = 0.02;
let seq = 0;

export function EditCanvas({ src, aspect, boxes, selected, onChange, onSelect }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const boxesRef = useRef(boxes);
  boxesRef.current = boxes;

  const point = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };

  const begin = (e: React.PointerEvent, d: Omit<Drag, 'sx' | 'sy'>) => {
    e.preventDefault();
    e.stopPropagation();
    ref.current!.setPointerCapture(e.pointerId);
    const p = point(e);
    setDrag({ ...d, sx: p.x, sy: p.y });
    onSelect(d.id);
  };

  const onBackgroundDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const p = point(e);
    const b: Box = { id: `b${Date.now().toString(36)}${seq++}`, x: p.x, y: p.y, w: 0, h: 0, prompt: '', label: 'object', text: '' };
    onChange([...boxesRef.current, b]);
    begin(e, { kind: 'new', id: b.id, orig: b });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = point(e);
    const { orig: o } = drag;
    let n: Box = o;
    if (drag.kind === 'new') {
      n = { ...o, x: Math.min(drag.sx, p.x), y: Math.min(drag.sy, p.y), w: Math.abs(p.x - drag.sx), h: Math.abs(p.y - drag.sy) };
    } else if (drag.kind === 'move') {
      n = { ...o, x: clamp(o.x + p.x - drag.sx, 0, 1 - o.w), y: clamp(o.y + p.y - drag.sy, 0, 1 - o.h) };
    } else {
      let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
      const c = drag.corner!;
      if (c.includes('w')) x0 = Math.min(p.x, x1 - MIN);
      if (c.includes('e')) x1 = Math.max(p.x, x0 + MIN);
      if (c.includes('n')) y0 = Math.min(p.y, y1 - MIN);
      if (c.includes('s')) y1 = Math.max(p.y, y0 + MIN);
      n = { ...o, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    onChange(boxesRef.current.map((b) => (b.id === drag.id ? n : b)));
  };

  const onUp = () => {
    if (drag?.kind === 'new') {
      const b = boxesRef.current.find((x) => x.id === drag.id);
      if (b && (b.w < MIN || b.h < MIN)) {
        onChange(boxesRef.current.filter((x) => x.id !== drag.id));
        onSelect(null);
      }
    }
    setDrag(null);
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (!selected || t.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        onChange(boxesRef.current.filter((b) => b.id !== selected));
        onSelect(null);
      } else if (e.key === 'Escape') onSelect(null);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [selected, onChange, onSelect]);

  return (
    <div className="edit-wrap">
      <div
        ref={ref}
        className={`edit-canvas${drag ? ' dragging' : ''}`}
        style={{ aspectRatio: `${aspect}`, width: `min(100%, calc(66vh * ${aspect}))` }}
        onPointerDown={onBackgroundDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <img src={src} alt="Source" draggable={false} />
        {boxes.map((b, i) => (
          <div
            key={b.id}
            className={`bbox${b.id === selected ? ' sel' : ''}`}
            style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, ['--c' as string]: boxColor(i) }}
            onPointerDown={(e) => begin(e, { kind: 'move', id: b.id, orig: b })}
          >
            <span className="bbox-tag">
              {i + 1}
              {b.label === 'text' ? ' · T' : b.label === 'character' ? ' · C' : ''}
              {b.prompt ? ` ${b.prompt.slice(0, 28)}${b.prompt.length > 28 ? '…' : ''}` : ''}
            </span>
            {(['nw', 'ne', 'sw', 'se'] as Corner[]).map((c) => (
              <i key={c} className={`handle ${c}`} onPointerDown={(e) => begin(e, { kind: 'resize', id: b.id, corner: c, orig: b })} />
            ))}
          </div>
        ))}
      </div>
      <p className="hint">Drag on the photo to draw a box · drag a box to move · corners resize · Del removes</p>
    </div>
  );
}
