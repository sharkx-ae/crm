import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { saveThen } from './save-then.ts';

const run = (over: Partial<Parameters<typeof saveThen>[0]> & { open?: () => boolean }) => {
  const calls = {
    leave: vi.fn(),
    inSheet: vi.fn(),
    gone: vi.fn(),
    end: vi.fn(),
    save: vi.fn(async () => 'saved'),
  };
  const done = saveThen({
    save: calls.save,
    stillOpen: over.open ?? (() => true),
    leave: calls.leave,
    failed: 'We could not save this.',
    inSheet: calls.inSheet,
    gone: calls.gone,
    end: calls.end,
    ...over,
  });
  return { calls, done };
};

describe('saveThen (M23-07)', () => {
  it('goes back once after a save when the sheet is still open', async () => {
    const { calls, done } = run({});
    await done;
    expect(calls.leave).toHaveBeenCalledTimes(1);
    expect(calls.end).toHaveBeenCalledTimes(1);
  });

  it('does not go back when the sheet was closed while it saved, so the screen under it stays', async () => {
    const { calls, done } = run({ open: () => false });
    await done;
    expect(calls.save).toHaveBeenCalledTimes(1); // the change itself still happened
    expect(calls.leave).not.toHaveBeenCalled();
    expect(calls.end).not.toHaveBeenCalled();
  });

  it('shows a failure inside the sheet while it is open, and keeps the sheet', async () => {
    const { calls, done } = run({
      save: async () => {
        throw new ApiError('FORBIDDEN', 403);
      },
    });
    await done;
    expect(calls.inSheet).toHaveBeenCalledTimes(1);
    expect(calls.leave).not.toHaveBeenCalled();
    expect(calls.gone).not.toHaveBeenCalled();
  });

  it('says what could not be saved for a server error, in the words of the sheet (M23-06)', async () => {
    const save = async () => {
      throw new ApiError('INTERNAL', 500);
    };
    const open = run({ save });
    await open.done;
    expect(open.calls.inSheet).toHaveBeenCalledWith('We could not save this.');
    const closed = run({ save, open: () => false });
    await closed.done;
    expect(closed.calls.gone).toHaveBeenCalledWith('We could not save this.');
  });

  it('tells a failure that comes after the sheet was closed, instead of losing it', async () => {
    const { calls, done } = run({
      open: () => false,
      save: async () => {
        throw new ApiError('INTERNAL', 0, { kind: 'network' });
      },
    });
    await done;
    expect(calls.gone).toHaveBeenCalledTimes(1);
    expect(calls.inSheet).not.toHaveBeenCalled();
  });

  it('says nothing for an answer of a session that is gone', async () => {
    const { calls, done } = run({
      save: async () => {
        throw new ApiError('INTERNAL', 0, { kind: 'stale' });
      },
    });
    await done;
    expect(calls.inSheet).not.toHaveBeenCalled();
    expect(calls.gone).not.toHaveBeenCalled();
  });
});

// The sheets cannot be rendered in these tests: each of them must end through saveThen, not through its own try/finally
// that goes back whatever happened.
describe('the sheets and forms that save end through saveThen', () => {
  const files = [
    'lead-mark',
    'lead-assign',
    'lead-note',
    'task/[id]',
    'integration-disconnect',
    'number-delete',
    'website-key',
    'ticket-status',
    'support/new',
  ];
  for (const f of files) {
    it(f, () => {
      const src = readFileSync(`src/app/${f}.tsx`, 'utf8');
      expect(src).toContain('saveThen(');
      expect(src).toContain('useStillOpen()');
    });
  }

  it('whatsapp-connect goes back after sharing only when it is still open', () => {
    const src = readFileSync('src/app/whatsapp-connect.tsx', 'utf8');
    expect(src).toContain('useStillOpen()');
    expect(src).toMatch(/stillOpen\(\)/);
  });
});

// M23-08: this router no longer sends `beforeRemove`, so a listener for it is never called and unsaved text is lost
// without a question. Every form with typed text asks through useLeaveGuard (usePreventRemove).
describe('forms with typed text ask before they are left', () => {
  it('the new-ticket form uses useLeaveGuard and listens for no beforeRemove', () => {
    const src = readFileSync('src/app/support/new.tsx', 'utf8');
    expect(src).toContain('useLeaveGuard(');
    expect(src).not.toContain('beforeRemove');
  });

  it('no screen listens for beforeRemove', () => {
    const { readdirSync, statSync } = require('node:fs') as typeof import('node:fs');
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = `${dir}/${name}`;
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && readFileSync(path, 'utf8').includes("'beforeRemove'")) {
          if (!path.endsWith('.test.ts')) hits.push(path);
        }
      }
    };
    walk('src/app');
    expect(hits).toEqual([]);
  });
});
