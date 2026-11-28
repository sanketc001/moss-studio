import { useRef, useState } from 'react';

interface Props {
  onFile: (f: Blob) => void;
  onSample: () => void;
  compact?: boolean;
}

export function Uploader({ onFile, onSample, compact }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const pick = (files: FileList | null) => {
    const f = files?.[0];
    if (f && f.type.startsWith('image/')) onFile(f);
  };
  return (
    <div
      className={`drop${over ? ' over' : ''}${compact ? ' compact' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        pick(e.dataTransfer.files);
      }}
      onClick={() => input.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
    >
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files)} />
      {compact ? (
        <span>Replace photo</span>
      ) : (
        <>
          <div className="drop-icon">⬒</div>
          <strong>Drop a product, place or person photo</strong>
          <span>or click to browse · paste with Ctrl+V</span>
          <button
            className="ghost sm"
            onClick={(e) => {
              e.stopPropagation();
              onSample();
            }}
          >
            Use a sample image
          </button>
        </>
      )}
    </div>
  );
}
