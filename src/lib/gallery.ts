import { useCallback, useEffect, useState } from 'react';
import type { GenMeta } from './meta';
import { blobToImage, canvasToBlob, makeCanvas } from './image';

/** Local, persistent gallery of every generated image (IndexedDB, this browser only). */

export interface GalleryRecord {
  id: string;
  createdAt: number;
  title: string;
  detail: string;
  width: number;
  height: number;
  blob: Blob;
  thumb: Blob;
  meta: GenMeta;
}

export type GalleryEntry = Omit<GalleryRecord, 'blob'>;

const DB = 'moss-studio';
let dbp: Promise<IDBDatabase> | null = null;

function db() {
  dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      const s = d.createObjectStore('images', { keyPath: 'id' });
      s.createIndex('wm', 'meta.wm');
      // keep big blobs out of list() reads
      d.createObjectStore('blobs');
      d.createObjectStore('sources');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}

function tx<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(stores, mode);
        const req = fn(t);
        t.oncomplete = () => resolve(req ? req.result : (undefined as T));
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error ?? new Error('Gallery write aborted (storage full?)'));
      }),
  );
}

async function makeThumb(blob: Blob, max = 480) {
  const img = await blobToImage(blob);
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const { c, ctx } = makeCanvas(img.naturalWidth * s, img.naturalHeight * s);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return { thumb: await canvasToBlob(c, 'image/webp', 0.85), width: img.naturalWidth, height: img.naturalHeight };
}

export async function saveToGallery(r: { id: string; title: string; detail: string; blob: Blob; meta: GenMeta }) {
  const { thumb, width, height } = await makeThumb(r.blob);
  const entry: GalleryEntry = { id: r.id, createdAt: Date.now(), title: r.title, detail: r.detail, width, height, thumb, meta: r.meta };
  await tx(['images', 'blobs'], 'readwrite', (t) => {
    t.objectStore('images').put(entry);
    t.objectStore('blobs').put(r.blob, r.id);
  });
  return entry;
}

export const listGallery = () =>
  tx<GalleryEntry[]>(['images'], 'readonly', (t) => t.objectStore('images').getAll()).then((xs) => xs.sort((a, b) => b.createdAt - a.createdAt));

export const getGalleryBlob = (id: string) => tx<Blob | undefined>(['blobs'], 'readonly', (t) => t.objectStore('blobs').get(id));

export const findByWatermark = (wm: number) =>
  tx<GalleryEntry | undefined>(['images'], 'readonly', (t) => t.objectStore('images').index('wm').get(wm));

export const deleteFromGallery = (ids: string[]) =>
  tx(['images', 'blobs'], 'readwrite', (t) => {
    for (const id of ids) {
      t.objectStore('images').delete(id);
      t.objectStore('blobs').delete(id);
    }
  });

export const saveSource = (id: string, blob: Blob) => tx(['sources'], 'readwrite', (t) => t.objectStore('sources').put(blob, id));
export const getSource = (id: string) => tx<Blob | undefined>(['sources'], 'readonly', (t) => t.objectStore('sources').get(id));

export interface GalleryState {
  items: (GalleryEntry & { thumbUrl: string })[];
  ready: boolean;
  error: string | null;
  add: (e: GalleryEntry) => void;
  remove: (ids: string[]) => Promise<void>;
}

export function useGallery(): GalleryState {
  const [items, setItems] = useState<GalleryState['items']>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listGallery()
      .then((xs) => live && setItems(xs.map((x) => ({ ...x, thumbUrl: URL.createObjectURL(x.thumb) }))))
      .catch((e) => live && setError(`Gallery unavailable: ${(e as Error).message ?? e}`))
      .finally(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);

  const add = useCallback((e: GalleryEntry) => setItems((xs) => [{ ...e, thumbUrl: URL.createObjectURL(e.thumb) }, ...xs.filter((x) => x.id !== e.id)]), []);
  const remove = useCallback(async (ids: string[]) => {
    await deleteFromGallery(ids);
    setItems((xs) => {
      xs.filter((x) => ids.includes(x.id)).forEach((x) => URL.revokeObjectURL(x.thumbUrl));
      return xs.filter((x) => !ids.includes(x.id));
    });
  }, []);
  return { items, ready, error, add, remove };
}
