import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../lib/log/index.ts';
import { runJob } from './run-job.ts';

describe('runJob failure log', () => {
  it('logs a redacted reason with the cause on a non-final attempt, then rethrows', async () => {
    const lines: string[] = [];
    const log = createLogger('info', { service: 'worker' });
    const spy = vi.spyOn(console, 'error').mockImplementation((line) => {
      lines.push(String(line));
    });
    try {
      const run = runJob(
        'webhook.process',
        async () => {
          throw new Error(
            'Failed query: insert into leads (name) values ($1) params: Layla Hassan,0501234567',
            { cause: new Error('inner reason for ana@example.com') },
          );
        },
        { log },
      );
      await expect(
        run([
          {
            id: 'job-1',
            data: { webhookEventId: '00000000-0000-4000-8000-000000000001' },
            retryCount: 0,
            retryLimit: 5,
          } as never,
        ]),
      ).rejects.toThrow('Failed query');
    } finally {
      spy.mockRestore();
    }
    const line = lines.find((l) => l.includes('job failed')) ?? '';
    expect(line).toContain('reason');
    expect(line).toContain('inner reason');
    expect(line).toContain('Failed query');
    expect(line).not.toContain('ana@example.com');
    expect(line).not.toContain('Layla');
    expect(line).not.toContain('0501234567');
  });
});
