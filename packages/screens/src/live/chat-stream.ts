/**
 * Live text of a chat run: `GET /v1/chat-runs/:id/stream`.
 *
 * The server emits `text`, `restart`, `done` and `ended` events. Every connection begins at the first word, so
 * opening or restarting clears what was shown before.
 */
import type { Refusal } from '@superseo/api-contract/primitives';
import { useEffect, useState } from 'react';
import { useEngine } from '../define/engine.ts';
import { organizationHeader } from '../session/session.ts';
import { streamHeaders } from './reader.ts';
import { createStreamParser } from './sse.ts';

export type ChatAnswerState = 'idle' | 'streaming' | 'done' | 'ended';

export interface ChatAnswer {
  readonly state: ChatAnswerState;
  readonly text: string;
  readonly refusal: Refusal | null;
}

const idle: ChatAnswer = { state: 'idle', text: '', refusal: null };

export function useChatAnswer(runId: string | null): ChatAnswer {
  const { config, platform, session } = useEngine();
  const [answer, setAnswer] = useState<ChatAnswer>(runId === null ? idle : { ...idle, state: 'streaming' });

  useEffect(() => {
    if (runId === null) {
      setAnswer(idle);
      return;
    }

    const activeRunId = runId;
    const controller = new AbortController();
    const { signal } = controller;
    let current = '';
    let finished = false;
    let cancelReader: (() => void) | null = null;

    setAnswer({ state: 'streaming', text: '', refusal: null });

    async function run(): Promise<void> {
      const now = session.get();
      const org = now.state === 'signed_in' && now.person.checks_organization ? now.person.org_id : null;
      const headers = streamHeaders({
        bearer: session.bearer,
        supportSession: session.viewAs.get,
      });
      if (org !== null) headers[organizationHeader] = org;

      const response = await platform.streamFetch(
        `${config.apiOrigin}/v1/chat-runs/${encodeURIComponent(activeRunId)}/stream`,
        {
          headers,
          signal,
          cache: 'no-store',
          credentials: session.bearer === undefined ? 'include' : 'omit',
        },
      );
      if (signal.aborted) return;
      if (!response.ok || response.body === null) {
        const body = (await response.json().catch(() => null)) as { refusal?: Refusal } | null;
        if (!signal.aborted) setAnswer({ state: 'ended', text: '', refusal: body?.refusal ?? null });
        return;
      }

      const reader = response.body.getReader();
      cancelReader = () => void reader.cancel().catch(() => {});
      const decoder = new TextDecoder();
      const parser = createStreamParser(({ name, data }) => {
        if (finished || signal.aborted) return;
        let body: unknown = null;
        if (data !== '') {
          try {
            body = JSON.parse(data);
          } catch {
            return;
          }
        }
        switch (name) {
          case 'text': {
            const next = (body as { text?: unknown } | null)?.text;
            if (typeof next === 'string') {
              current += next;
              setAnswer({ state: 'streaming', text: current, refusal: null });
            }
            break;
          }
          case 'restart':
            current = '';
            setAnswer({ state: 'streaming', text: '', refusal: null });
            break;
          case 'done':
            finished = true;
            setAnswer({ state: 'done', text: current, refusal: null });
            controller.abort();
            break;
          case 'ended':
            finished = true;
            setAnswer({ state: 'ended', text: current, refusal: (body as Refusal | null) ?? null });
            controller.abort();
            break;
        }
      });

      try {
        for (;;) {
          const part = await reader.read();
          if (part.done || finished || signal.aborted) break;
          parser.push(decoder.decode(part.value, { stream: true }));
        }
        if (!finished && !signal.aborted) {
          setAnswer({ state: 'ended', text: current, refusal: null });
        }
      } finally {
        cancelReader?.();
        cancelReader = null;
      }
    }

    run().catch(() => {
      if (!finished && !signal.aborted) {
        setAnswer({ state: 'ended', text: current, refusal: null });
      }
    });

    return () => {
      controller.abort();
      cancelReader?.();
    };
  }, [runId, config.apiOrigin, platform, session]);

  return answer;
}
