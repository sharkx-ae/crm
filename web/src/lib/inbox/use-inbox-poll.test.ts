// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SignalSource } from './signal.ts';
import { useInboxPoll } from './use-inbox-poll.ts';

const PROJECT = '11111111-1111-4111-8111-111111111111';

function harness() {
  let emit: () => void = () => {};
  const source: SignalSource = ({ onSignal }) => {
    emit = () => onSignal({ conversationIds: 'all', summary: true });
    return () => {};
  };
  const post = vi.fn();
  const onData = vi.fn();
  renderHook(() =>
    useInboxPoll({
      projectId: PROJECT,
      body: () => ({ parts: ['summary'] }),
      paused: () => false,
      post,
      onData,
      source,
    }),
  );
  return { emit: () => emit(), post, onData };
}

describe('useInboxPoll', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps a single request in flight', async () => {
    let resolve: (value: { status: number; json: () => Promise<unknown> }) => void = () => {};
    const { emit, post } = harness();
    post.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    emit();
    emit();
    expect(post).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({ status: 200, json: async () => ({ ok: true }) });
    });
    emit();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('waits out a failure before the next poll', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const { emit, post } = harness();
    post.mockResolvedValue({ status: 500, json: async () => ({}) });
    emit();
    await act(async () => {
      await Promise.resolve();
    });
    expect(post).toHaveBeenCalledTimes(1);
    emit();
    expect(post).toHaveBeenCalledTimes(1);
    vi.mocked(Date.now).mockReturnValue(1_005_000);
    emit();
    expect(post).toHaveBeenCalledTimes(2);
  });
});
