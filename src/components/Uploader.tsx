import { useRef } from 'react';
import type { Subject } from '../lib/types';

interface Props {
  onFile: (f: Blob) => void;
  onSample: () => void;
  subject: Subject;
  compact?: boolean;
  /** A file is being dragged over the window (drops are handled app-wide). */
  dragging?: boolean;
}

export function Uploader({ onFile, onSample, subject, compact, dragging }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const pick = (files: FileList | null) => {
    const f = files?.[0];
    if (f && f.type.startsWith('image/')) onFile(f);
  };
  const fileInput = (
    <input
      ref={input}
      type="file"
      accept="image/*"
      hidden
      onChange={(e) => {
        pick(e.target.files);
        e.target.value = '';
      }}
    />
  );
  if (compact) {
    return (
      <>
        {fileInput}
        <button className="ghost sm" onClick={() => input.current?.click()}>Replace photo</button>
      </>
    );
  }
  return (
    <div className={`drop${dragging ? ' over' : ''}`} onClick={() => input.current?.click()}>
      {fileInput}
      <div className="drop-icon">⬒</div>
      <strong>Drop a product, place or person photo</strong>
      <span>or paste with Ctrl+V · dropping an image made here restores all of its settings</span>
      <div className="drop-actions" onClick={(e) => e.stopPropagation()}>
        <button className="primary sm" onClick={() => input.current?.click()}>Choose photo</button>
        <button className="ghost sm" onClick={onSample}>Use the sample {subject} photo</button>
      </div>
    </div>
  );
}
