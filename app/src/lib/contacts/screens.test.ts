import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContactProfile, ContactRow } from '../../contracts/contacts.ts';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, OTHER_PROJECT, PROJECT, person, settle } from '../testing/phone.ts';

// The Contacts screens themselves (M15), drawn with an api that answers when the test says so.
const phone = fakePhone();
const { default: Contacts } = await import('../../app/contacts.tsx');
const { default: Filter } = await import('../../app/contact-filter.tsx');
const { default: Contact } = await import('../../app/contact/[id].tsx');
const { default: DeleteContact } = await import('../../app/contact-delete.tsx');
const { contactStore } = await import('../data/contact-store.ts');
const { leadStore, notesStore } = await import('../data/lead-store.ts');
const { pipelineStore } = await import('../data/pipeline-store.ts');
const { Linking } = await import('react-native');

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const AT = '2026-12-01T10:00:00.000Z';
const row = (n: number, name: string): ContactRow => ({
  ...{ id: id(n), name, phone: null, phoneDisplay: null, email: null, leadCount: 1 },
  ...{ latestStatus: 'new', lastActivityAt: AT, company: null },
});
const profile = (over: Partial<ContactProfile> = {}): ContactProfile => ({
  contact: {
    ...{ id: id(1), name: 'Layla', email: 'layla@example.com', createdAt: AT },
    ...{ phone: '+971500000001', phoneDisplay: '+971 50 000 0001' },
  },
  ...{ company: null, leads: [], chats: [], notes: [], statusChanges: [] },
  ...over,
});
const someone = (n: number, name: string) => ({
  ...{ id: id(n), name, phoneDisplay: null, email: null, leadCount: 1 },
});
const gone = new ApiError('NOT_FOUND', 404);
const project = phone.project.project;

beforeEach(() => {
  contactStore.clear();
  pipelineStore.clear();
  phone.me = person();
  phone.params = { id: id(1), projectId: PROJECT };
  phone.project.project = project;
});
afterEach(() => vi.useRealTimers());

describe('deleting a person', () => {
  const ask = (people = [{ id: id(1) }]) =>
    contactStore.askDelete({ id: id(1), projectId: PROJECT, name: 'Layla', people });

  it('two fast taps send one request, say one thing and go back once', async () => {
    let calls = 0;
    ask([{ id: id(1) }, { id: id(2) }]);
    phone.api = {
      deleteContact: vi.fn(async () => (++calls > 1 ? Promise.reject(gone) : { ok: true })),
    };
    const s = phone.show(DeleteContact);
    expect(s.text()).toContain('\u2068Layla\u2069 and all their leads'); // an Arabic name must not turn it round
    s.pressTwice(t('contacts.delete.confirm'));
    await settle();
    expect(phone.api.deleteContact).toHaveBeenCalledTimes(1);
    expect(phone.toast.mock.calls).toEqual([[t('contacts.toast.deleted'), undefined]]);
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('Pipeline does not keep the card of who was deleted, and keeps its filters', async () => {
    const stage = { id: 's', name: 'New lead', position: 0, isDefault: true };
    pipelineStore.setFilters({ ...pipelineStore.get().filters, status: 'new' });
    pipelineStore.open('board');
    pipelineStore.loaded(pipelineStore.begin(), {
      columns: [{ stage, total: 1, cards: [{ id: 'lead', name: 'Layla' }] }],
    } as never);
    expect(pipelineStore.get().board).not.toBeNull();
    ask();
    phone.api = { deleteContact: async () => ({ ok: true }) };
    phone.show(DeleteContact).press(t('contacts.delete.confirm'));
    await settle();
    expect(pipelineStore.get().board).toBeNull();
    expect(pipelineStore.get().filters.status).toBe('new');
    expect(phone.router.dismissTo).toHaveBeenCalledWith('/contacts');
  });

  it('an answer lost after a delete that worked: the profile asks again and finds nobody', async () => {
    phone.api = { contact: vi.fn(async () => profile()) };
    const under = phone.show(Contact);
    await settle();
    expect(under.text()).toContain('Layla');
    ask();
    phone.api.contact = vi.fn(async () => Promise.reject(gone));
    phone.api.deleteContact = async () =>
      Promise.reject(new ApiError('INTERNAL', 0, { kind: 'timeout' }));
    phone.show(DeleteContact).press(t('contacts.delete.confirm'));
    await settle();
    expect(phone.api.contact).toHaveBeenCalled();
    expect(phone.toast).toHaveBeenCalledWith(t('contacts.toast.gone'), 'error');
    expect(phone.router.dismissTo).toHaveBeenCalledWith('/contacts');
    expect(under.text()).not.toContain('Layla');
  });

  it('with nobody to ask about, the sheet says so and can be closed', () => {
    const s = phone.show(DeleteContact);
    expect(s.all().some((e) => e.props.title === t('contacts.toast.gone'))).toBe(true);
    s.press(t('common.close'));
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });
});

describe('the profile', () => {
  it('someone deleted by a colleague: back to the list, and Leads, Inbox and Tasks ask again', async () => {
    const before = leadStore.version();
    phone.api = { contact: async () => Promise.reject(gone) };
    phone.show(Contact);
    await settle();
    expect(phone.toast.mock.calls).toEqual([[t('contacts.toast.gone'), 'error']]);
    expect(phone.router.dismissTo).toHaveBeenCalledTimes(1);
    expect(leadStore.version()).toBeGreaterThan(before);
  });

  it('shows a note that was just written on one of the leads', async () => {
    phone.api = { contact: vi.fn(async () => profile()) };
    phone.show(Contact);
    await settle();
    notesStore.bump();
    await settle();
    expect(phone.api.contact).toHaveBeenCalledTimes(2);
  });

  it('never stands under the name of another client project', async () => {
    phone.api = { contact: async () => profile() };
    const s = phone.show(Contact);
    await settle();
    expect(s.text()).toContain('Layla');
    phone.project.project = (phone.project.options as { id: string }[]).find(
      (o) => o.id === OTHER_PROJECT,
    );
    s.render();
    expect(s.text()).not.toContain('Layla');
    expect(phone.router.dismissTo).toHaveBeenCalledWith('/contacts');
  });

  it('a company stays open under a colleague when the person it was opened by is deleted', async () => {
    const people = [someone(1, 'Nora'), someone(2, 'Sami'), someone(3, 'Lena')];
    const company = { domain: 'northwind.example', people };
    phone.api = { contact: vi.fn(async () => profile({ company })) };
    phone.show(Contact);
    await settle();
    contactStore.deleted(id(1));
    await settle();
    expect(phone.api.contact).toHaveBeenLastCalledWith(id(2), PROJECT);
    expect(phone.router.dismissTo).not.toHaveBeenCalled();
  });

  it('says so when the phone cannot call or mail', async () => {
    const openURL = vi.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no app'));
    phone.api = { contact: async () => profile() };
    const s = phone.show(Contact);
    await settle();
    s.press(t('leads.detail.call', { phone: '+971 50 000 0001' }));
    s.press(t('leads.detail.emailTo', { email: 'layla@example.com' }));
    await settle();
    expect(openURL.mock.calls).toEqual([['tel:+971500000001'], ['mailto:layla@example.com']]);
    expect(phone.toast).toHaveBeenCalledTimes(2);
    expect(phone.toast).toHaveBeenLastCalledWith(t('leads.detail.openFailed'), 'error');
    openURL.mockRestore();
  });

  it('pulled down, it shows that it is asking until the answer is there', async () => {
    phone.api = { contact: async () => profile() };
    const s = phone.show(Contact);
    await settle();
    type Pull = { refreshControl: { props: { refreshing: boolean; onRefresh: () => void } } };
    const pull = () => s.find('ScrollView').map((e) => e.props as Pull)[0]?.refreshControl.props;
    let answer = (_: ContactProfile) => {};
    phone.api.contact = () => new Promise((r) => (answer = r));
    pull()?.onRefresh();
    expect(pull()?.refreshing).toBe(true);
    answer(profile());
    await settle();
    expect(pull()?.refreshing).toBe(false);
  });

  it('a client user finds no contact and nothing is asked', async () => {
    phone.me = person('client');
    phone.api = { contact: vi.fn(), contacts: vi.fn() };
    for (const Screen of [Contacts, Filter, Contact, DeleteContact]) phone.show(Screen);
    await settle();
    expect(phone.api.contact).not.toHaveBeenCalled();
    expect(phone.api.contacts).not.toHaveBeenCalled();
  });
});

describe('the list', () => {
  const box = (s: ReturnType<typeof phone.show>) => s.find('TextInput')[0]?.props.value;

  it('the search of one client project is not carried into the next', async () => {
    vi.useFakeTimers();
    phone.api = { contacts: vi.fn(async () => ({ rows: [row(1, 'Layla')], total: 1 })) };
    const s = phone.show(Contacts);
    s.type('Layla ');
    await vi.advanceTimersByTimeAsync(500);
    expect(phone.api.contacts).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: PROJECT, q: 'Layla' }),
    );
    expect(box(s)).toBe('Layla '); // the space stays, or no second word could be started
    // As in the app: the screen is drawn for the new client project first, the stores are emptied just after it.
    phone.project.project = (phone.project.options as { id: string }[]).find(
      (o) => o.id === OTHER_PROJECT,
    );
    s.render();
    contactStore.clear();
    await vi.advanceTimersByTimeAsync(500);
    expect(box(s)).toBe('');
    expect(phone.api.contacts).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: OTHER_PROJECT, q: undefined }),
    );
  });

  it('draws a company once, and cuts a search that is too long for the api', async () => {
    const company = { domain: 'northwind.example', people: 2 };
    const rows = [1, 2].map((n) => ({ ...row(n, 'Nora'), company }));
    phone.api = { contacts: vi.fn(async () => ({ rows, total: 2 })) };
    const s = phone.show(Contacts);
    await settle();
    expect(s.text().match(/northwind/g)).toHaveLength(1);
    vi.useFakeTimers();
    s.type('a'.repeat(300));
    await vi.advanceTimersByTimeAsync(500);
    expect(phone.api.contacts).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'a'.repeat(120) }),
    );
  });

  it('the filter sheet names a number only when it is known', async () => {
    const show = (s: ReturnType<typeof phone.show>) => s.text().match(/^Show.*$/m)?.[0];
    let answer = (_: unknown) => {};
    phone.api = { contacts: () => new Promise((r) => (answer = r)) };
    phone.show(Contacts);
    const sheet = phone.show(Filter);
    expect(show(sheet)).toBe('Show contacts');
    answer({ rows: [row(1, 'Layla')], total: 214 });
    await settle();
    expect(show(sheet)).toBe('Show 214 contacts');
    contactStore.setFilters({ status: 'sql' });
    await settle();
    expect(show(sheet)).toBe('Show contacts');
  });
});
