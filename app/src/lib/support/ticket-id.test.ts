import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, person, settle } from '../testing/phone.ts';

const phone = fakePhone();
const { default: NewTicket } = await import('../../app/support/new.tsx');

describe('a ticket that is sent again (M23-46)', () => {
  it('keeps its id while nothing changed, so the api does not make a second one', async () => {
    const sent: { clientRequestId: string; projectId: string; subject: string }[] = [];
    phone.me = person('client');
    phone.api = {
      createTicket: vi.fn(async (body) => {
        sent.push(body);
        throw new ApiError('INTERNAL', 0, { kind: 'network' });
      }),
    };
    const s = phone.show(NewTicket);
    s.type('Leads are missing', t('support.form.subject'));
    s.type('Since this morning no lead has come in.', t('support.form.message'));
    const send = async () => {
      s.press(t('support.form.send'));
      await settle();
    };
    await send();
    await send();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]).toMatchObject({ projectId: PROJECT, subject: 'Leads are missing' });
    s.type('Leads are late', t('support.form.subject'));
    await send();
    expect(sent[2]?.clientRequestId).not.toBe(sent[0]?.clientRequestId);
  });
});
