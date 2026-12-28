/** Tests for `useChatAnswer(runId)` SSE hook (`GET /v1/chat-runs/:id/stream`). */
import { fixedId } from '@superseo/testing/ids';
import { act, screen as page, waitFor } from '@testing-library/react';
import { useMemo } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EngineContext, useEngine } from '../src/define/engine.ts';
import { useChatAnswer } from '../src/live/index.ts';
import { main, mainAnswers, pages } from './frames.tsx';

afterEach(() => {
  delete pages.Chats;
});

function controlledStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      controller = ctrl;
    },
  });
  return {
    body,
    push: (chunk: string) => controller.enqueue(encoder.encode(chunk)),
    close: () => controller.close(),
  };
}

function Probe({ runId }: { runId: string | null }) {
  const answer = useChatAnswer(runId);
  return (
    <>
      <span data-testid="state">{answer.state}</span>
      <span data-testid="text">{answer.text}</span>
      <span data-testid="refusal">{answer.refusal?.next?.text ?? ''}</span>
    </>
  );
}

function WithStreamFetch({ runId, streamFetch }: { runId: string | null; streamFetch: typeof fetch }) {
  const engine = useEngine();
  const wrapped = useMemo(
    () => ({ ...engine, platform: { ...engine.platform, streamFetch } }),
    [engine, streamFetch],
  );
  return (
    <EngineContext value={wrapped}>
      <Probe runId={runId} />
    </EngineContext>
  );
}

describe('useChatAnswer', () => {
  it('stays idle and opens no fetch when runId is null', async () => {
    const streamFetch = vi.fn<typeof fetch>();
    pages.Chats = () => <WithStreamFetch runId={null} streamFetch={streamFetch} />;
    await main.renderScreen('Chats', { answers: mainAnswers });
    expect(page.getByTestId('state').textContent).toBe('idle');
    expect(page.getByTestId('text').textContent).toBe('');
    expect(streamFetch).not.toHaveBeenCalled();
  });

  it('streams text across chunk boundaries, handles restart, and completes on done', async () => {
    const runId = fixedId('run', 'chat');
    const stream = controlledStream();
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    const streamFetch: typeof fetch = async (url, init) => {
      seen.push({ url: String(url), init });
      return new Response(stream.body, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    };
    pages.Chats = () => <WithStreamFetch runId={runId} streamFetch={streamFetch} />;
    await main.renderScreen('Chats', { answers: mainAnswers });
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]?.url).toContain(`/v1/chat-runs/${runId}/stream`);
    const headers = new Headers(seen[0]?.init?.headers);
    expect(headers.get('accept')).toBe('text/event-stream');
    expect(headers.get('x-superseo-app')).toBe('1');
    expect(page.getByTestId('state').textContent).toBe('streaming');

    await act(async () => {
      stream.push(': here\n\nevent: text\nda');
      stream.push('ta: {"text":"Draft "}\n\nevent: text\ndata: {"text":"one"}\n\n');
    });
    await waitFor(() => expect(page.getByTestId('text').textContent).toBe('Draft one'));

    await act(async () => {
      stream.push('event: restart\ndata: {}\n\nevent: text\ndata: {"text":"Final answer"}\n\n');
    });
    await waitFor(() => expect(page.getByTestId('text').textContent).toBe('Final answer'));

    await act(async () => {
      stream.push('event: done\ndata: {}\n\n');
    });
    await waitFor(() => expect(page.getByTestId('state').textContent).toBe('done'));
    expect(page.getByTestId('text').textContent).toBe('Final answer');
    expect(seen[0]?.init?.signal?.aborted).toBe(true);
  });

  it('stops on ended event with refusal details', async () => {
    const runId = fixedId('run', 'ended');
    const stream = controlledStream();
    const streamFetch: typeof fetch = async () =>
      new Response(stream.body, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    pages.Chats = () => <WithStreamFetch runId={runId} streamFetch={streamFetch} />;
    await main.renderScreen('Chats', { answers: mainAnswers });
    await act(async () => {
      stream.push(
        'event: ended\ndata: {"reason":"not_found","next":{"text":"Run is no longer available."}}\n\n',
      );
    });
    await waitFor(() => expect(page.getByTestId('state').textContent).toBe('ended'));
    expect(page.getByTestId('refusal').textContent).toBe('Run is no longer available.');
  });

  it('handles HTTP refusal cleanly', async () => {
    const runId = fixedId('run', 'refused');
    const streamFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          refusal: { reason: 'not_found', next: { text: 'Not found.' } },
        }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      );
    pages.Chats = () => <WithStreamFetch runId={runId} streamFetch={streamFetch} />;
    const drawn = await main.renderScreen('Chats', { answers: mainAnswers });
    await waitFor(() => expect(page.getByTestId('state').textContent).toBe('ended'));
    expect(page.getByTestId('refusal').textContent).toBe('Not found.');
    drawn.unmount();
  });

  it('aborts an open stream on unmount', async () => {
    const runId = fixedId('run', 'abort');
    const stream = controlledStream();
    let signal: AbortSignal | null | undefined;
    const streamFetch: typeof fetch = async (_url, init) => {
      signal = init?.signal;
      return new Response(stream.body, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    };
    pages.Chats = () => <WithStreamFetch runId={runId} streamFetch={streamFetch} />;
    const drawn = await main.renderScreen('Chats', { answers: mainAnswers });
    await waitFor(() => expect(signal).toBeDefined());
    expect(signal?.aborted).toBe(false);
    drawn.unmount();
    expect(signal?.aborted).toBe(true);
  });
});
