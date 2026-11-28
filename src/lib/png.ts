/** Minimal PNG text-chunk reader/writer (tEXt + uncompressed iTXt). */

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array, start = 0, end = bytes.length) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function isPng(b: Uint8Array) {
  return b.length > 8 && SIG.every((v, i) => b[i] === v);
}

interface Chunk {
  type: string;
  start: number; // offset of length field
  end: number; // offset after crc
  data: Uint8Array;
}

function* chunks(b: Uint8Array): Generator<Chunk> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 8;
  while (p + 12 <= b.length) {
    const len = dv.getUint32(p);
    const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    const end = p + 12 + len;
    if (end > b.length) return;
    yield { type, start: p, end, data: b.subarray(p + 8, p + 8 + len) };
    if (type === 'IEND') return;
    p = end;
  }
}

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
const utf8d = new TextDecoder();
const utf8e = new TextEncoder();

/** All tEXt / uncompressed iTXt entries, keyed by keyword. */
export function readTextChunks(b: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isPng(b)) return out;
  for (const c of chunks(b)) {
    if (c.type === 'tEXt') {
      const z = c.data.indexOf(0);
      if (z > 0) out[latin1(c.data.subarray(0, z))] = latin1(c.data.subarray(z + 1));
    } else if (c.type === 'iTXt') {
      const d = c.data;
      const z = d.indexOf(0);
      if (z <= 0 || d[z + 1] !== 0) continue; // compressed iTXt not supported
      const lang = d.indexOf(0, z + 3);
      const tkw = d.indexOf(0, lang + 1);
      if (lang < 0 || tkw < 0) continue;
      out[latin1(d.subarray(0, z))] = utf8d.decode(d.subarray(tkw + 1));
    }
  }
  return out;
}

function makeChunk(type: string, data: Uint8Array) {
  const c = new Uint8Array(12 + data.length);
  const dv = new DataView(c.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) c[4 + i] = type.charCodeAt(i);
  c.set(data, 8);
  dv.setUint32(8 + data.length, crc32(c, 4, 8 + data.length));
  return c;
}

export interface TextEntry {
  key: string;
  value: string;
  /** Use iTXt (UTF-8). Default for non-latin1 values. */
  utf8?: boolean;
}

function entryChunk({ key, value, utf8 }: TextEntry) {
  const k = utf8e.encode(key);
  const needUtf8 = utf8 || /[^\x00-\xff]/.test(value);
  if (!needUtf8) {
    const v = Uint8Array.from(value, (ch) => ch.charCodeAt(0));
    const d = new Uint8Array(k.length + 1 + v.length);
    d.set(k);
    d.set(v, k.length + 1);
    return makeChunk('tEXt', d);
  }
  const v = utf8e.encode(value);
  // keyword \0 compFlag compMethod lang \0 translatedKeyword \0 text
  const d = new Uint8Array(k.length + 5 + v.length);
  d.set(k);
  d.set(v, k.length + 5);
  return makeChunk('iTXt', d);
}

/** Insert text chunks right after IHDR, replacing any existing entries with the same keys. */
export function writeTextChunks(b: Uint8Array, entries: TextEntry[]): Uint8Array {
  if (!isPng(b)) throw new Error('Not a PNG');
  const keys = new Set(entries.map((e) => e.key));
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  for (const c of chunks(b)) {
    if (c.type === 'tEXt' || c.type === 'iTXt') {
      const z = c.data.indexOf(0);
      if (keys.has(latin1(c.data.subarray(0, z)))) continue;
    }
    parts.push(b.subarray(c.start, c.end));
    if (c.type === 'IHDR') parts.push(...entries.map(entryChunk));
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
