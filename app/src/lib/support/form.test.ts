import { describe, expect, it } from 'vitest';
import { canSendTicket, hasTypedText, ticketProblems } from './form.ts';
import { ticketSender } from './sender.ts';

describe('the new-ticket form', () => {
  it('needs 3 to 120 characters of subject and 1 to 4,000 of message, spaces not counted', () => {
    expect(ticketProblems('ab', 'x')).toEqual({ subject: 'short', message: null });
    expect(ticketProblems('  ab  ', 'x').subject).toBe('short');
    expect(ticketProblems('abc', '   ')).toEqual({ subject: null, message: 'empty' });
    expect(ticketProblems('x'.repeat(121), 'x').subject).toBe('long');
    expect(ticketProblems('abc', 'x'.repeat(4001)).message).toBe('long');
    expect(canSendTicket('abc', 'x')).toBe(true);
    expect(canSendTicket('x'.repeat(120), 'x'.repeat(4000))).toBe(true);
    expect(canSendTicket('', '')).toBe(false);
  });

  it('asks before discarding only when something was typed', () => {
    expect(hasTypedText('', '')).toBe(false);
    expect(hasTypedText('  ', '\n')).toBe(false);
    expect(hasTypedText('a', '')).toBe(true);
    expect(hasTypedText('', 'b')).toBe(true);
  });
});

describe('ticketSender', () => {
  it('keeps one request id across retries and makes a new one only after a send worked', async () => {
    let n = 0;
    const seen: string[] = [];
    let fail = true;
    const sender = ticketSender(
      async (body) => {
        seen.push(body.clientRequestId);
        if (fail) throw new Error('offline');
        return body;
      },
      () => `id-${++n}`,
    );
    await expect(sender.send('p', 'Subject', 'Message')).rejects.toThrow();
    await expect(sender.send('p', 'Subject', 'Message')).rejects.toThrow();
    fail = false;
    await sender.send('p', 'Subject', 'Message');
    expect(seen).toEqual(['id-1', 'id-1', 'id-1']); // three attempts, one id: the api makes one ticket
    expect(sender.currentId()).toBe('id-2');
  });

  it('makes a new request id when the text is edited after a failed send, so the edit is not dropped', async () => {
    let n = 0;
    const seen: { id: string; subject: string }[] = [];
    let fail = true;
    const sender = ticketSender(
      async (body) => {
        seen.push({ id: body.clientRequestId, subject: body.subject });
        if (fail) throw new Error('timeout');
        return body;
      },
      () => `id-${++n}`,
    );
    await expect(sender.send('p', 'Hepl', 'Message')).rejects.toThrow();
    await expect(sender.send('p', 'Hepl', 'Message')).rejects.toThrow(); // same text: same id
    fail = false;
    await sender.send('p', 'Help', 'Message'); // the typo fixed: a new id
    expect(seen).toEqual([
      { id: 'id-1', subject: 'Hepl' },
      { id: 'id-1', subject: 'Hepl' },
      { id: 'id-2', subject: 'Help' },
    ]);
  });
});
