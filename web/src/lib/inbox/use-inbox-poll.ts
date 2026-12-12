'use client';

import { useEffect, useRef } from 'react';
import { backoffMs, jitter, pollingSource, type SignalSource } from './signal.ts';

type PollResponse = { status: number; json: () => Promise<unknown>; retryAfterSec?: number };

// One poll at a time. Errors back off. A 429 waits for the server's retry hint. Paused while a dialog is open.
export function useInboxPoll(o: {
  projectId: string;
  body: () => unknown;
  paused: () => boolean;
  post: (body: unknown, signal: AbortSignal) => Promise<PollResponse>;
  onData: (data: unknown) => void;
  source?: SignalSource;
}): void {
  const { projectId, body, paused, post, onData, source = pollingSource } = o;
  const bodyRef = useRef(body);
  const pausedRef = useRef(paused);
  const postRef = useRef(post);
  const onDataRef = useRef(onData);
  bodyRef.current = body;
  pausedRef.current = paused;
  postRef.current = post;
  onDataRef.current = onData;

  useEffect(() => {
    let stopped = false;
    let inflight = false;
    let controller: AbortController | null = null;
    let waitUntil = 0;
    let failures = 0;

    const unsub = source({
      projectId,
      paused: () => pausedRef.current(),
      onSignal: () => {
        if (stopped || inflight || pausedRef.current() || Date.now() < waitUntil) return;
        inflight = true;
        controller = new AbortController();
        const current = controller;
        void postRef
          .current(bodyRef.current(), current.signal)
          .then(async (res) => {
            if (stopped || current.signal.aborted) return;
            if (res.status === 429) {
              failures += 1;
              waitUntil = Date.now() + (res.retryAfterSec ?? backoffMs(failures) / 1000) * 1000;
              return;
            }
            if (res.status >= 400) {
              failures += 1;
              waitUntil = Date.now() + jitter(backoffMs(failures));
              return;
            }
            failures = 0;
            waitUntil = 0;
            onDataRef.current(await res.json());
          })
          .catch(() => {
            if (stopped || current.signal.aborted) return;
            failures += 1;
            waitUntil = Date.now() + jitter(backoffMs(failures));
          })
          .finally(() => {
            if (controller === current) inflight = false;
          });
      },
    });

    return () => {
      stopped = true;
      controller?.abort();
      unsub();
    };
  }, [projectId, source]);
}
