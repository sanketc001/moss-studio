import { useCallback, useEffect, useRef, useState } from 'react';
import type { ResultItem } from './types';
import { executeJob, retryJob, type Job } from './pipelines';

/**
 * Client-side job queue. Every Generate click appends jobs; they run `concurrency` at a time
 * (the GPU runs one anyway). Each job has its own AbortController, so any queued job can be
 * dropped and any running one stopped without touching the rest.
 */

type State = 'queued' | 'running' | 'finished';
interface Entry {
  job: Job;
  state: State;
  ac?: AbortController;
}

export interface QueueApi {
  enqueue: (jobs: Job[]) => void;
  cancel: (id: string) => void;
  cancelAll: () => void;
  /** Re-queue a finished/failed/cancelled job (fresh seed unless keepSeed). */
  retry: (id: string, keepSeed: boolean) => void;
  forget: (id: string) => void;
  counts: { queued: number; running: number };
}

const base = (j: Job, status: ResultItem['status'], extra: Partial<ResultItem> = {}): ResultItem => ({
  id: j.id, group: j.group, title: j.title, detail: j.detail, status, prompt: j.req.prompt, ...extra,
});

export function useJobQueue(emit: (it: ResultItem) => void, concurrency = 1): QueueApi {
  const entries = useRef(new Map<string, Entry>());
  const order = useRef<string[]>([]);
  const [counts, setCounts] = useState({ queued: 0, running: 0 });
  const emitRef = useRef(emit);
  emitRef.current = emit;

  const recount = useCallback(() => {
    let queued = 0, running = 0;
    for (const e of entries.current.values()) {
      if (e.state === 'queued') queued++;
      else if (e.state === 'running') running++;
    }
    setCounts({ queued, running });
    // keep queue positions on the cards fresh
    let pos = 0;
    for (const id of order.current) {
      const e = entries.current.get(id);
      if (e?.state === 'queued') emitRef.current(base(e.job, 'queued', { position: ++pos }));
    }
  }, []);

  const pump = useCallback(() => {
    let running = [...entries.current.values()].filter((e) => e.state === 'running').length;
    for (const id of order.current) {
      if (running >= concurrency) break;
      const e = entries.current.get(id);
      if (!e || e.state !== 'queued') continue;
      running++;
      const ac = new AbortController();
      e.state = 'running';
      e.ac = ac;
      emitRef.current(base(e.job, 'pending', { startedAt: Date.now() }));
      executeJob(e.job, ac.signal)
        .then(({ blob, meta }) => emitRef.current(base(e.job, 'done', { blob, url: URL.createObjectURL(blob), meta })))
        .catch((err: Error) =>
          emitRef.current(ac.signal.aborted ? base(e.job, 'cancelled', { error: 'Stopped' }) : base(e.job, 'error', { error: err.message })),
        )
        .finally(() => {
          e.state = 'finished';
          e.ac = undefined;
          order.current = order.current.filter((x) => x !== id);
          pump();
        });
    }
    recount();
  }, [concurrency, recount]);

  const enqueue = useCallback(
    (jobs: Job[]) => {
      for (const job of jobs) {
        entries.current.set(job.id, { job, state: 'queued' });
        order.current.push(job.id);
        emitRef.current(base(job, 'queued'));
      }
      pump();
    },
    [pump],
  );

  const cancel = useCallback(
    (id: string) => {
      const e = entries.current.get(id);
      if (!e) return;
      if (e.state === 'running') e.ac?.abort(); // finally() advances the queue
      else if (e.state === 'queued') {
        e.state = 'finished';
        order.current = order.current.filter((x) => x !== id);
        emitRef.current(base(e.job, 'cancelled', { error: 'Removed from queue' }));
        recount();
      }
    },
    [recount],
  );

  const cancelAll = useCallback(() => {
    for (const id of [...order.current].reverse()) cancel(id); // drop waiting jobs first so none starts
    for (const [id, e] of entries.current) if (e.state === 'running') cancel(id);
  }, [cancel]);

  const retry = useCallback(
    (id: string, keepSeed: boolean) => {
      const e = entries.current.get(id);
      if (!e || e.state !== 'finished') return;
      enqueue([retryJob(e.job, keepSeed)]);
    },
    [enqueue],
  );

  const forget = useCallback((id: string) => {
    const e = entries.current.get(id);
    if (e?.state === 'finished') entries.current.delete(id);
  }, []);

  // stop everything when the page goes away
  useEffect(() => () => [...entries.current.values()].forEach((e) => e.ac?.abort()), []);

  return { enqueue, cancel, cancelAll, retry, forget, counts };
}
