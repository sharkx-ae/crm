import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContactProfile } from '../../contracts/contacts.ts';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, person, settle } from '../testing/phone.ts';

// Edit lead and delete lead on the phone (M24 S8), drawn with an api that answers when the test says so.
const phone = fakePhone();
const { default: Edit } = await import('../../app/lead-edit.tsx');
const { default: Delete } = await import('../../app/lead-delete.tsx');
const { default: Actions } = await import('../../app/lead-actions.tsx');
const { default: Pick } = await import('../../app/appointment-pick.tsx');
const { default: LeadPage } = await import('../../app/lead/[id].tsx');
const { default: Profile } = await import('../../app/contact/[id].tsx');
const { leadStore } = await import('../data/lead-store.ts');
const { contactStore } = await import('../data/contact-store.ts');
const { appointmentStore } = await import('../data/appointment-store.ts');
const { taskStore } = await import('../data/task-store.ts');
const { clearForProjectChange, clearForSignOut } = await import('../data/store-registry.ts');

const LEAD = '00000000-0000-4000-8000-0000000000b1';
const SECOND = '00000000-0000-4000-8000-0000000000b2';
const row = {
  id: LEAD,
  name: 'Layla',
  phone: '+971501234567',
  phoneDisplay: '+971 50 123 4567',
  email: 'layla@example.com',
  source: 'website',
  campaign: 'Spring',
  services: null,
  product: null,
  appointmentAt: null,
  status: 'new',
  reason: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  answers: {},
  ownerId: null,
  ownerName: null,
};
const detail = (over: object = {}, view = 'staff') => ({
  view,
  lead: { ...row, ...over },
  qualification: { reasons: [], mqlDefinition: '', sqlDefinition: '' },
  owners: [],
  whatsappState: 'none',
  tasks: [],
  assignees: [],
  timeline: [],
});
const lost = () => new ApiError('INTERNAL', 0, { kind: 'timeout' });
const notFound = () => new ApiError('NOT_FOUND', 404);
const signedOut = [
  ['dropped answer', new ApiError('UNAUTHENTICATED', 0, { kind: 'stale' })],
  ['401', new ApiError('UNAUTHENTICATED', 401)],
] as const;

/** A call the test answers itself. */
function held<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { call: vi.fn(() => promise), resolve, reject };
}

beforeEach(() => {
  leadStore.clear();
  contactStore.clear();
  appointmentStore.clear();
  phone.me = person('manager');
  phone.offline = false;
  phone.focused = true;
  phone.router.canGoBack = () => true;
  phone.params = { id: LEAD, projectId: PROJECT };
  phone.api = { lead: vi.fn(async () => detail()) };
});

async function edit() {
  const s = phone.show(Edit);
  await settle();
  return s;
}
const saveButton = (s: Awaited<ReturnType<typeof edit>>) =>
  s.all().find((e) => e.props.label === t('leads.edit.save'));
const footerWords = (s: Awaited<ReturnType<typeof edit>>) =>
  s.all().map((e) => e.props.text ?? e.props.error);

describe('Edit lead', () => {
  it('shows the shared note and the fields in the web order; Save only once something changed', async () => {
    const s = await edit();
    expect(s.text()).toContain(t('leads.edit.sharedHint'));
    const labels = s.find('TextInput').map((e) => e.props.accessibilityLabel);
    expect(labels).toEqual(
      (['name', 'phone', 'email', 'campaign', 'services', 'product'] as const).map((f) =>
        t(`leads.edit.${f}`),
      ),
    );
    expect(saveButton(s)).toBeUndefined();
    expect(phone.guarded()).toBe(false);
    s.type('Layla H', t('leads.edit.name'));
    expect(saveButton(s)).toBeDefined();
    expect(phone.guarded()).toBe(true); // leaving now asks first
    s.type('Layla', t('leads.edit.name'));
    expect(saveButton(s)).toBeUndefined();
  });

  it('phone and email have their keyboards', async () => {
    const s = await edit();
    const [, phoneBox, email] = s.find('TextInput');
    expect(phoneBox?.props.keyboardType).toBe('phone-pad');
    expect(email?.props.keyboardType).toBe('email-address');
    expect(email?.props.autoCapitalize).toBe('none');
  });

  it('sends only the changed fields, an emptied one as null, and closes', async () => {
    phone.api.updateLead = vi.fn(async () => ({ lead: row, changed: true }));
    const s = await edit();
    s.type('Layla H', t('leads.edit.name'));
    s.type('', t('leads.edit.campaign'));
    s.press(t('leads.edit.save'));
    await settle();
    expect(phone.api.updateLead).toHaveBeenCalledWith(LEAD, {
      projectId: PROJECT,
      name: 'Layla H',
      campaign: null,
    });
    expect(phone.toast).toHaveBeenCalledWith(t('leads.toast.edited'));
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('chooses a day and a time on the sheets, and will not save one without the other', async () => {
    phone.api.updateLead = vi.fn(async () => ({ lead: row, changed: true }));
    const s = await edit();
    const choose = async (part: 'day' | 'time') => {
      s.press(new RegExp(`^${t('leads.edit.appointment')}. ${t(`leads.edit.${part}`)}`));
      const sheet = phone.show(Pick);
      sheet.press(/^Set /);
      await settle();
    };
    await choose('day');
    s.press(t('leads.edit.save'));
    await settle();
    expect(footerWords(s)).toContain(t('leads.edit.errors.appointment_invalid'));
    expect(phone.api.updateLead).not.toHaveBeenCalled();
    await choose('time');
    s.press(t('leads.edit.save'));
    await settle();
    expect(phone.api.updateLead).toHaveBeenCalledWith(LEAD, {
      projectId: PROJECT,
      appointment: expect.stringMatching(/^\d{4}-\d\d-\d\dT09:00$/),
    });
  });

  it('Clear empties the appointment', async () => {
    phone.api.lead = vi.fn(async () => detail({ appointmentAt: '2026-12-01T05:30:00.000Z' }));
    phone.api.updateLead = vi.fn(async () => ({ lead: row, changed: true }));
    const s = await edit();
    expect(s.text()).toContain('09:30');
    s.press(t('leads.edit.clear'));
    s.press(t('leads.edit.save'));
    await settle();
    expect(phone.api.updateLead).toHaveBeenCalledWith(LEAD, {
      projectId: PROJECT,
      appointment: null,
    });
  });

  it('says under the phone that another contact has the number, and stays', async () => {
    phone.api.updateLead = vi.fn(async () => {
      throw new ApiError('CONFLICT', 409, {
        details: { issues: [{ path: 'phone', code: 'phone_taken' }] },
      });
    });
    const s = await edit();
    s.type('050 999 9999', t('leads.edit.phone'));
    s.press(t('leads.edit.save'));
    await settle();
    expect(footerWords(s)).toContain(t('leads.edit.errors.phone_taken'));
    expect(phone.router.back).not.toHaveBeenCalled();
  });

  it('a lost answer: reads the lead again and closes when it shows what was typed', async () => {
    const s = await edit();
    s.type('Layla H', t('leads.edit.name'));
    phone.api.updateLead = vi.fn(async () => Promise.reject(lost()));
    phone.api.lead = vi.fn(async () => detail({ name: 'Layla H' }));
    s.press(t('leads.edit.save'));
    await settle();
    expect(phone.api.updateLead).toHaveBeenCalledTimes(1);
    expect(phone.toast).toHaveBeenCalledWith(t('leads.toast.edited'));
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('a lost answer and nothing saved: the form stays, and nothing is sent again by itself', async () => {
    const s = await edit();
    s.type('Layla H', t('leads.edit.name'));
    phone.api.updateLead = vi.fn(async () => Promise.reject(lost()));
    s.press(t('leads.edit.save'));
    await settle();
    await settle();
    expect(phone.api.updateLead).toHaveBeenCalledTimes(1);
    expect(phone.router.back).not.toHaveBeenCalled();
    expect(phone.toast).not.toHaveBeenCalled();
    expect(s.find('TextInput')[0]?.props.value).toBe('Layla H');
    expect(saveButton(s)).toBeDefined();
  });

  // R3-6: the new value may be stored, so typing the old one back must still be a change that can be saved.
  it('a lost answer and no second reading: the old name typed back can still be saved', async () => {
    const s = await edit();
    s.type('Layla H', t('leads.edit.name'));
    phone.api.updateLead = vi.fn(async () => Promise.reject(lost()));
    phone.api.lead = vi.fn(async () => Promise.reject(lost()));
    s.press(t('leads.edit.save'));
    await settle();
    s.type('Layla', t('leads.edit.name'));
    expect(saveButton(s)).toBeDefined();
    expect(phone.guarded()).toBe(true);
    phone.api.updateLead = vi.fn(async () => ({ lead: row, changed: true }));
    s.press(t('leads.edit.save'));
    await settle();
    expect(phone.api.updateLead).toHaveBeenCalledWith(LEAD, {
      projectId: PROJECT,
      name: 'Layla',
    });
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  // V1-1: the save may have worked, and a task carries the lead's name.
  it('a lost answer and no second reading: the Tasks list is told to ask again', async () => {
    const s = await edit();
    s.type('Layla H', t('leads.edit.name'));
    phone.api.updateLead = vi.fn(async () => Promise.reject(lost()));
    phone.api.lead = vi.fn(async () => Promise.reject(lost()));
    const before = taskStore.version();
    s.press(t('leads.edit.save'));
    await settle();
    expect(taskStore.version()).toBeGreaterThan(before);
  });

  // V1-2: the save can still land after that reading, so typing the old text back must stay a change.
  it('a lost answer and a reading without what was sent: the old name can still be saved', async () => {
    const s = await edit();
    s.type('Layla H', t('leads.edit.name'));
    phone.api.updateLead = vi.fn(async () => Promise.reject(lost()));
    s.press(t('leads.edit.save')); // the reading shows the old name
    await settle();
    s.type('Layla', t('leads.edit.name'));
    expect(saveButton(s)).toBeDefined();
    phone.api.updateLead = vi.fn(async () => ({ lead: row, changed: true }));
    s.press(t('leads.edit.save'));
    await settle();
    expect(phone.api.updateLead).toHaveBeenCalledWith(LEAD, {
      projectId: PROJECT,
      name: 'Layla',
    });
  });

  it.each(signedOut)('signed out during the save (%s): nothing is said or done', async (_n, e) => {
    const save = held<never>();
    const s = await edit();
    s.type('Layla H', t('leads.edit.name'));
    phone.api.updateLead = save.call;
    s.press(t('leads.edit.save'));
    clearForSignOut();
    save.reject(e);
    await settle();
    expect(phone.toast).not.toHaveBeenCalled();
    expect(phone.alert).not.toHaveBeenCalled();
    expect(phone.router.back).not.toHaveBeenCalled();
    expect(phone.api.lead).toHaveBeenCalledTimes(1);
  });

  it('another client project during the save: its lists and stores are not written to', async () => {
    const save = held<{ lead: object; changed: boolean }>();
    const s = await edit();
    s.type('Layla H', t('leads.edit.name'));
    phone.api.updateLead = save.call;
    s.press(t('leads.edit.save'));
    clearForProjectChange();
    save.resolve({ lead: { ...row, name: 'Layla H' }, changed: true });
    await settle();
    expect(phone.api.lead).toHaveBeenCalledTimes(1);
    expect(leadStore.get(LEAD)).toBeUndefined();
  });

  it('a lead deleted elsewhere: says it is gone and closes', async () => {
    phone.api.lead = vi.fn(async () => Promise.reject(notFound()));
    await edit();
    await settle();
    expect(phone.toast).toHaveBeenCalledWith(t('leads.toast.gone'), 'error');
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });
});

async function sheet() {
  const s = phone.show(Delete);
  await settle();
  return s;
}

describe('Delete lead', () => {
  it('has the web words, Cancel first', async () => {
    const s = await sheet();
    expect(s.all().some((e) => e.props.title === t('leads.delete.title'))).toBe(true);
    expect(s.text()).toContain(t('leads.delete.stays'));
    const words = s.all().map((e) => e.props.label);
    expect(words.indexOf(t('leads.delete.cancel'))).toBeLessThan(
      words.indexOf(t('leads.delete.confirm')),
    );
  });

  it('deletes once: a second tap sends nothing, also after the answer', async () => {
    phone.api.deleteLead = vi.fn(async () => ({ ok: true }));
    const bumped = vi.spyOn(contactStore, 'bump');
    const s = await sheet();
    s.pressTwice(t('leads.delete.confirm'));
    await settle();
    expect(phone.api.deleteLead).toHaveBeenCalledTimes(1);
    expect(phone.api.deleteLead).toHaveBeenCalledWith(LEAD, PROJECT);
    expect(phone.toast.mock.calls).toEqual([[t('leads.toast.deleted')]]);
    expect(phone.router.back).toHaveBeenCalledTimes(1);
    expect(leadStore.isDeleted(LEAD)).toBe(true);
    expect(leadStore.get(LEAD)).toBeUndefined();
    expect(bumped).toHaveBeenCalled();
  });

  it('already gone counts as done, as on the web', async () => {
    phone.api.deleteLead = vi.fn(async () => Promise.reject(notFound()));
    const s = await sheet();
    phone.api.lead = vi.fn(async () => Promise.reject(notFound()));
    s.press(t('leads.delete.confirm'));
    await settle();
    expect(phone.toast.mock.calls).toEqual([[t('leads.toast.deleted')]]);
    expect(leadStore.isDeleted(LEAD)).toBe(true);
  });

  // R4-1: an api without the M24 routes answers 404 to DELETE, the same as for a lead that is gone.
  it('404 from delete but the lead can still be read: says it failed and keeps the lead', async () => {
    phone.api.deleteLead = vi.fn(async () => Promise.reject(notFound()));
    const s = await sheet();
    s.press(t('leads.delete.confirm'));
    await settle();
    expect(footerWords(s)).toContain(t('common.saveFailed'));
    expect(phone.toast).not.toHaveBeenCalled();
    expect(phone.router.back).not.toHaveBeenCalled();
    expect(leadStore.isDeleted(LEAD)).toBe(false);
    expect(phone.api.deleteLead).toHaveBeenCalledTimes(1);
  });

  it('404 from delete and the read fails for another reason: nothing is taken as deleted', async () => {
    phone.api.deleteLead = vi.fn(async () => Promise.reject(notFound()));
    const s = await sheet();
    phone.api.lead = vi.fn(async () => Promise.reject(lost()));
    s.press(t('leads.delete.confirm'));
    await settle();
    expect(footerWords(s)).toContain(t('common.saveFailed'));
    expect(phone.toast).not.toHaveBeenCalled();
    expect(leadStore.isDeleted(LEAD)).toBe(false);
  });

  it('a lost answer: looks again, and gone means it worked', async () => {
    const s = await sheet();
    phone.api.deleteLead = vi.fn(async () => Promise.reject(lost()));
    phone.api.lead = vi.fn(async () => Promise.reject(notFound()));
    s.press(t('leads.delete.confirm'));
    await settle();
    expect(phone.api.deleteLead).toHaveBeenCalledTimes(1);
    expect(phone.toast.mock.calls).toEqual([[t('leads.toast.deleted')]]);
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('a lost answer and the lead still there: says so, and sends nothing again', async () => {
    const s = await sheet();
    phone.api.deleteLead = vi.fn(async () => Promise.reject(lost()));
    s.press(t('leads.delete.confirm'));
    await settle();
    await settle();
    expect(phone.api.deleteLead).toHaveBeenCalledTimes(1);
    expect(phone.router.back).not.toHaveBeenCalled();
    expect(phone.toast).not.toHaveBeenCalled();
    expect(leadStore.isDeleted(LEAD)).toBe(false);
  });

  it.each(signedOut)(
    'signed out during the delete (%s): nothing is said or done',
    async (_n, e) => {
      const call = held<never>();
      phone.api.deleteLead = call.call;
      const s = await sheet();
      s.press(t('leads.delete.confirm'));
      clearForSignOut();
      call.reject(e);
      await settle();
      expect(phone.toast).not.toHaveBeenCalled();
      expect(phone.alert).not.toHaveBeenCalled();
      expect(phone.router.back).not.toHaveBeenCalled();
      expect(leadStore.isDeleted(LEAD)).toBe(false);
    },
  );

  it('another client project during the delete: its lists are left alone', async () => {
    const call = held<{ ok: true }>();
    phone.api.deleteLead = call.call;
    const s = await sheet();
    s.press(t('leads.delete.confirm'));
    clearForProjectChange();
    const bumped = vi.spyOn(contactStore, 'bump');
    call.resolve({ ok: true });
    await settle();
    expect(bumped).not.toHaveBeenCalled();
    expect(leadStore.get(LEAD)).toBeUndefined();
  });
});

const headerMenu = (s: { find: (type: unknown) => { props: Record<string, unknown> }[] }) =>
  s
    .find('StackScreen')
    .map((e) => (e.props.options as { headerRight?: () => { props: object } }).headerRight)
    .find(Boolean)?.() as { props: { label: string; onPress: () => void } } | undefined;

describe('the lead page', () => {
  it('has the menu for staff, with Edit and Delete', async () => {
    const page = phone.show(LeadPage);
    await settle();
    const menu = headerMenu(page);
    expect(menu?.props.label).toBe(t('leads.row.actions', { name: 'Layla' }));
    menu?.props.onPress();
    expect(phone.router.push).toHaveBeenCalledWith({
      pathname: '/lead-actions',
      params: { id: LEAD, projectId: PROJECT },
    });
    phone.show(Actions).press(t('leads.row.edit'));
    expect(phone.router.replace).toHaveBeenCalledWith({
      pathname: '/lead-edit',
      params: { id: LEAD, projectId: PROJECT },
    });
    phone.show(Actions).press(t('leads.row.delete'));
    expect(phone.router.replace).toHaveBeenLastCalledWith({
      pathname: '/lead-delete',
      params: { id: LEAD, projectId: PROJECT },
    });
  });

  it('closes when its lead is deleted', async () => {
    phone.show(LeadPage);
    await settle();
    leadStore.deleted(LEAD);
    await settle();
    expect(phone.router.back).toHaveBeenCalledTimes(1);
    expect(phone.toast).not.toHaveBeenCalled(); // the delete sheet has said it
  });

  // R3-8: from a notification or a link.
  it('says that the lead is gone when a deleted one is opened again', async () => {
    leadStore.deleted(LEAD);
    phone.show(LeadPage);
    await settle();
    expect(phone.toast.mock.calls).toEqual([[t('leads.toast.gone'), 'error']]);
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('a client user has no menu, and the three screens are not found', async () => {
    phone.me = person('client');
    phone.api.lead = vi.fn(async () => detail({}, 'client'));
    const page = phone.show(LeadPage);
    await settle();
    expect(headerMenu(page)).toBeUndefined();
    for (const Screen of [Edit, Delete, Actions]) {
      const s = phone.show(Screen);
      await settle();
      expect(s.text()).toContain(t('shell.notFound.title'));
    }
  });
});

describe('the contact profile', () => {
  const lead = (id: string) => ({
    id,
    contactId: 'c1',
    status: 'new',
    source: 'website',
    campaign: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    stageName: null,
    ownerName: null,
  });
  const profile = (ids: string[]) =>
    ({
      contact: {
        id: 'c1',
        name: 'Layla',
        email: null,
        phone: null,
        phoneDisplay: null,
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      company: null,
      leads: ids.map(lead),
      chats: [],
      notes: [],
      statusChanges: [],
    }) as unknown as ContactProfile;
  const show = async (ids: string[]) => {
    phone.params = { id: 'c1', projectId: PROJECT };
    phone.api = { contact: vi.fn(async () => profile(ids)) };
    const s = phone.show(Profile);
    await settle();
    return s;
  };
  const edits = (s: Awaited<ReturnType<typeof show>>) =>
    s.all().filter((e) => e.props.icon === 'edit');

  it('has Edit beside the name with one lead', async () => {
    const s = await show([LEAD]);
    expect(edits(s).map((e) => e.props.label)).toEqual([
      t('contacts.profile.editLead', { name: 'Layla' }),
    ]);
    s.press(t('contacts.profile.editLead', { name: 'Layla' }));
    expect(phone.router.push).toHaveBeenCalledWith({
      pathname: '/lead-edit',
      params: { id: LEAD, projectId: PROJECT },
    });
  });

  it('has Edit on each lead with several', async () => {
    const s = await show([LEAD, SECOND]);
    expect(edits(s)).toHaveLength(2);
    const second = edits(s)[1]?.props.onPress as () => void;
    second();
    expect(phone.router.push).toHaveBeenCalledWith({
      pathname: '/lead-edit',
      params: { id: SECOND, projectId: PROJECT },
    });
  });

  // R3-1: a company profile is opened by one person's id, and the api answers 404 for a person without leads.
  const company = (open: string, ids: readonly string[]) => {
    const person = (id: string) => ({
      id,
      name: id,
      phoneDisplay: null,
      email: null,
      leadCount: 1,
    });
    return {
      ...profile([]),
      contact: { ...profile([]).contact, id: open },
      company: { domain: 'example.com', people: ids.map(person) },
      leads: ids.map((id) => ({ ...lead(id === 'c1' ? LEAD : SECOND), contactId: id })),
    } as unknown as ContactProfile;
  };

  it('a company: the only lead of the person it was opened by is deleted, a colleague takes over', async () => {
    phone.params = { id: 'c1', projectId: PROJECT };
    phone.api = {
      contact: vi.fn(async (id: string) => {
        if (!leadStore.isDeleted(LEAD)) return company(id, ['c1', 'c2']);
        if (id === 'c1') throw notFound();
        return company(id, ['c2']);
      }),
    };
    const s = phone.show(Profile);
    await settle();
    leadStore.deleted(LEAD);
    await settle();
    await settle();
    expect(phone.api.contact).toHaveBeenLastCalledWith('c2', PROJECT);
    expect(phone.toast).not.toHaveBeenCalled();
    expect(phone.router.dismissTo).not.toHaveBeenCalled();
    expect(s.text()).toContain('c2');
  });

  it('goes back to the list when its last lead was deleted', async () => {
    await show([LEAD]);
    leadStore.deleted(LEAD);
    await settle();
    expect(phone.router.dismissTo).toHaveBeenCalledWith('/contacts');
    expect(phone.api.contact).toHaveBeenCalledTimes(1);
  });
});

// R3-3: another screen (a tapped link or notification) may be on top when the answer arrives. R3-7: a screen opened by a
// link has nothing behind it.
describe('leaving after a save or a delete', () => {
  const save = async () => {
    const call = held<{ lead: object; changed: boolean }>();
    const s = await edit();
    s.type('Layla H', t('leads.edit.name'));
    phone.api.updateLead = call.call;
    s.press(t('leads.edit.save'));
    return { s, answer: () => call.resolve({ lead: { ...row, name: 'Layla H' }, changed: true }) };
  };
  const remove = async () => {
    const call = held<{ ok: true }>();
    phone.api.deleteLead = call.call;
    const s = await sheet();
    s.press(t('leads.delete.confirm'));
    return { s, answer: () => call.resolve({ ok: true }) };
  };
  const both = [
    ['a save', save],
    ['a delete', remove],
  ] as const;

  it.each(both)('another screen on top during %s: waits, then closes itself', async (_n, start) => {
    const { s, answer } = await start();
    phone.focused = false;
    answer();
    await settle();
    expect(phone.router.back).not.toHaveBeenCalled();
    phone.focused = true;
    s.render();
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it.each(both)(
    'another client project during %s: no message, and no other screen is closed',
    async (_n, start) => {
      const { answer } = await start();
      clearForProjectChange();
      phone.focused = false;
      answer();
      await settle();
      expect(phone.toast).not.toHaveBeenCalled();
      expect(phone.router.back).not.toHaveBeenCalled();
    },
  );

  it.each(both)('nothing to go back to after %s: Leads', async (_n, start) => {
    phone.router.canGoBack = () => false;
    const { answer } = await start();
    answer();
    await settle();
    expect(phone.router.replace).toHaveBeenCalledExactlyOnceWith('/leads');
    expect(phone.router.back).not.toHaveBeenCalled();
  });

  it('nothing to go back to and the lead is gone: Leads', async () => {
    phone.router.canGoBack = () => false;
    phone.api.lead = vi.fn(async () => Promise.reject(notFound()));
    await edit();
    await settle();
    expect(phone.router.replace).toHaveBeenCalledExactlyOnceWith('/leads');
  });

  it('Cancel on a delete sheet with nothing behind it goes to Leads', async () => {
    phone.router.canGoBack = () => false;
    const s = await sheet();
    s.press(t('leads.delete.cancel'));
    expect(phone.router.replace).toHaveBeenCalledExactlyOnceWith('/leads');
  });
});

describe('after a save', () => {
  // R3-4
  it('the reading that follows does not undo a newer change on the open lead', async () => {
    const reading = held<ReturnType<typeof detail>>();
    leadStore.set(LEAD, detail() as never);
    phone.api.updateLead = vi.fn(async () => ({
      lead: { ...row, name: 'Layla H' },
      changed: true,
    }));
    const s = await edit();
    s.type('Layla H', t('leads.edit.name'));
    let readings = 0;
    phone.api.lead = vi.fn(() => {
      readings += 1;
      return readings === 1
        ? reading.call()
        : Promise.resolve(detail({ name: 'Layla H', status: 'mql' }));
    });
    s.press(t('leads.edit.save'));
    await settle();
    // Marked while the reading is on its way, which was made before the mark.
    leadStore.patch(LEAD, { ...row, name: 'Layla H', status: 'mql' } as never);
    reading.resolve(detail({ name: 'Layla H' }));
    await settle();
    await settle();
    expect(leadStore.get(LEAD)?.lead).toMatchObject({ name: 'Layla H', status: 'mql' });
  });

  // R3-5
  it('the tasks of the lead carry the new name, and the Tasks list asks again', async () => {
    const task = (id: string, leadId: string) =>
      ({ id, leadId, leadName: 'Layla', title: 'Call' }) as never;
    taskStore.load([task('one', LEAD), task('other', SECOND)], 'Asia/Dubai');
    const before = taskStore.version();
    phone.api.updateLead = vi.fn(async () => ({
      lead: { ...row, name: 'Layla H' },
      changed: true,
    }));
    const s = await edit();
    s.type('Layla H', t('leads.edit.name'));
    s.press(t('leads.edit.save'));
    await settle();
    expect(taskStore.get('one')?.leadName).toBe('Layla H');
    expect(taskStore.get('other')?.leadName).toBe('Layla');
    expect(taskStore.version()).toBeGreaterThan(before);
  });
});
