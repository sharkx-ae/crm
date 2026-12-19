import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { apiCall } from '../../../../../lib/api/client.ts';
import { POST as more } from './more/route.ts';
import { POST } from './route.ts';

vi.mock('../../../../../lib/api/client.ts', () => ({ apiCall: vi.fn() }));

const PROJECT = '11111111-1111-4111-8111-111111111111';
const CHAT = '22222222-2222-4222-8222-222222222222';

beforeAll(() => {
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('API_URL', 'http://localhost:4000');
  vi.stubEnv('INTERNAL_API_TOKEN', 'x'.repeat(32));
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('NODE_ENV', 'test');
});

function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', ...headers },
    body: JSON.stringify(body),
  });
}

const ctx = { params: Promise.resolve({ projectId: PROJECT }) };

describe('inbox poll route', () => {
  it('refuses a cross-site request and a bad body, and the address has no search term', async () => {
    const cross = await POST(
      post(
        `http://localhost:3000/api/projects/${PROJECT}/inbox`,
        { parts: ['summary'] },
        { origin: 'https://evil.test' },
      ),
      ctx,
    );
    expect(cross.status).toBe(403);
    expect(cross.headers.get('cache-control')).toBe('no-store');

    const url = `http://localhost:3000/api/projects/${PROJECT}/inbox`;
    const bad = await POST(post(url, { parts: ['summary'], q: 'a' }), ctx);
    expect(bad.status).toBe(422);
    const body = (await bad.json()) as {
      error: { details: { issues: { path: string; code: string }[] } };
    };
    expect(body.error.details.issues.some((issue) => issue.path === 'q')).toBe(true);
    expect(JSON.stringify(body)).not.toContain('"a"');
    expect(url.includes('q=')).toBe(false);
  });

  it('fans out the requested parts and reports a missing thread', async () => {
    vi.mocked(apiCall).mockImplementation(async (_schema, path) => {
      if (String(path).endsWith('/summary')) {
        return { numbers: [], unreadChats: 0, totalChats: 0, servedAt: '2026-06-01T00:00:00.000Z' };
      }
      if (String(path).includes('/messages')) return null;
      throw new Error(`unexpected ${String(path)}`);
    });
    const res = await POST(
      post(`http://localhost:3000/api/projects/${PROJECT}/inbox`, {
        parts: ['summary', 'thread'],
        conversationId: CHAT,
      }),
      ctx,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const json = await res.json();
    expect(json.servedAt).toBe('2026-06-01T00:00:00.000Z');
    expect(json.threadGone).toBe(true);
    expect(json.summary.totalChats).toBe(0);
  });
});

describe('inbox more route', () => {
  it('requires a conversation for an older message page', async () => {
    const res = await more(
      post(`http://localhost:3000/api/projects/${PROJECT}/inbox/more`, {
        kind: 'messages',
        cursor: 'abc',
      }),
      ctx,
    );
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(
      json.error.details.issues.some((issue: { path: string }) => issue.path === 'conversationId'),
    ).toBe(true);
  });

  it('passes the older-message cursor as before to the thread api', async () => {
    vi.mocked(apiCall).mockResolvedValue({
      chat: {
        conversationId: CHAT,
        numberId: PROJECT,
        numberLabel: 'Main',
        contactId: PROJECT,
        contactName: 'Ada',
        contactPhone: '+971501111111',
        contactPhoneDisplay: '+971 50 111 1111',
        lastMessageAt: '2026-06-01T00:00:00.000Z',
        lastInboundAt: '2026-06-01T00:00:00.000Z',
        lastOutboundAt: null,
        lastPreview: 'hi',
        lastType: 'text',
        lead: null,
        numberHealth: 'connected',
        unreadCount: 1,
        starred: false,
      },
      messages: [],
      nextCursor: null,
    });
    const res = await more(
      post(`http://localhost:3000/api/projects/${PROJECT}/inbox/more`, {
        kind: 'messages',
        conversationId: CHAT,
        cursor: 'abc123',
      }),
      ctx,
    );
    expect(res.status).toBe(200);
    expect(vi.mocked(apiCall)).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining(`/projects/${PROJECT}/inbox/chats/${CHAT}/messages?before=abc123`),
    );
  });
});
