import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, settle } from '../testing/phone.ts';

const phone = fakePhone();
let file = 'one.pdf';
vi.doMock('expo-document-picker', () => ({
  getDocumentAsync: async () => ({
    canceled: false,
    assets: [
      {
        uri: `file:///app/cache/DocumentPicker/${file}`,
        name: file,
        mimeType: 'application/pdf',
        size: 9,
      },
    ],
  }),
}));
vi.stubGlobal(
  'fetch',
  vi.fn(async () => new Response('x')),
);
const { Composer } = await import('../../components/inbox/composer.tsx');
afterEach(() => vi.useRealTimers());

const SEND = t('inbox.composer.send');
const CHAT = 'c1';
type Answer = 'ok' | 'fail';
/** A composer whose sends are answered one after the other. */
const open = (...answers: Answer[]) => {
  const ids: string[] = [];
  const send = async (id: string) => {
    ids.push(id);
    if (answers.shift() === 'fail') throw new ApiError('INTERNAL', 0, { kind: 'network' });
  };
  phone.api = {
    sendMessage: vi.fn((_p: string, _c: string, _t: string, id: string) => send(id)),
    sendMedia: vi.fn((_p: string, _c: string, _f: unknown, _t: string, id: string) => send(id)),
  };
  const s = phone.show(Composer, {
    projectId: PROJECT,
    chat: { conversationId: CHAT },
    name: 'Layla',
    block: null,
    onSent: vi.fn(),
  });
  const say = async (text: string) => {
    s.type(text);
    s.press(SEND);
    await settle();
  };
  const attach = async (name: string) => {
    file = name;
    vi.useFakeTimers();
    s.press(t('inbox.attach.label'));
    s.press(t('inbox.attach.document'));
    await vi.advanceTimersByTimeAsync(400);
    vi.useRealTimers();
    await vi.waitFor(() => expect(s.text()).toContain(name));
  };
  return { ...s, ids, say, attach };
};

describe('the id a reply is sent with (M23-45, M23-46)', () => {
  it('is the same when the same reply is sent again after a failure', async () => {
    const s = open('fail', 'ok');
    await s.say('hello');
    expect(s.text()).toContain(t('inbox.composer.error.generic'));
    s.press(SEND);
    await settle();
    expect(phone.api.sendMessage).toHaveBeenLastCalledWith(PROJECT, CHAT, 'hello', s.ids[0]);
    expect(s.ids).toHaveLength(2);
  });

  it('is new for a text corrected after a failure: the api would keep the first text', async () => {
    const s = open('fail', 'ok');
    await s.say('helo');
    await s.say('hello');
    expect(new Set(s.ids).size).toBe(2);
  });

  it('is new for the same words sent twice on purpose', async () => {
    const s = open('ok', 'ok');
    await s.say('thanks');
    await s.say('thanks');
    expect(new Set(s.ids).size).toBe(2);
  });

  it('is new when the file was taken off after a failure', async () => {
    const s = open('fail', 'ok');
    await s.attach('one.pdf');
    await s.say('look');
    s.press(t('inbox.attach.remove', { name: 'one.pdf' }));
    s.press(SEND);
    await settle();
    expect(phone.api.sendMedia).toHaveBeenCalledTimes(1);
    expect(phone.api.sendMessage).toHaveBeenCalledTimes(1);
    expect(new Set(s.ids).size).toBe(2);
  });
});
