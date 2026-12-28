import { describe, expect, it, vi } from 'vitest';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, settle } from '../testing/phone.ts';

const phone = fakePhone();
const { leadStore } = await import('../data/lead-store.ts');
const { default: Mark } = await import('../../app/lead-mark.tsx');
const { default: Assign } = await import('../../app/lead-assign.tsx');

const LEAD = 'lead-1';
const detail = {
  view: 'staff',
  lead: { id: LEAD, name: 'Layla', status: 'new', ownerId: null },
  qualification: { reasons: ['Wrong number', 'No budget'], mqlDefinition: '', sqlDefinition: '' },
  owners: [{ id: 'u1', name: 'Omar' }],
};
const open = async (Sheet: unknown) => {
  leadStore.clear();
  phone.params = { id: LEAD, projectId: PROJECT };
  phone.api = {
    lead: vi.fn(async () => detail),
    markLead: vi.fn(async () => ({ lead: detail.lead })),
    assignLead: vi.fn(async () => ({ lead: { ...detail.lead, ownerId: 'u1' } })),
  };
  const s = phone.show(Sheet);
  await settle();
  return s;
};

describe('a lead sheet opened by a link or from a chat (M23-29)', () => {
  it('Assign asks the api for the lead it does not have, and saves the chosen owner', async () => {
    const s = await open(Assign);
    expect(phone.api.lead).toHaveBeenCalledWith(LEAD, PROJECT);
    s.press('Omar');
    s.press(t('leads.assign.save'));
    await settle();
    expect(phone.api.assignLead).toHaveBeenCalledWith(LEAD, { projectId: PROJECT, ownerId: 'u1' });
  });

  it('Mark asks for it too, and a lead that is known already is not asked for again', async () => {
    const s = await open(Mark);
    expect(phone.api.lead).toHaveBeenCalledWith(LEAD, PROJECT);
    expect(s.text()).toContain(t('leads.mark.mql'));
    phone.show(Assign);
    await settle();
    expect(phone.api.lead).toHaveBeenCalledTimes(1);
  });
});

describe('the mark sheet (M23-46)', () => {
  it.each([
    ['mql', t('leads.mark.mql')],
    ['sql', t('leads.mark.sql')],
  ])(
    'sends %s for the choice that says so, with the client project and no reason',
    async (to, label) => {
      const s = await open(Mark);
      s.press(label);
      s.press(t('leads.mark.save'));
      await settle();
      expect(phone.api.markLead).toHaveBeenCalledWith(LEAD, { projectId: PROJECT, to });
      expect(phone.toast).toHaveBeenCalledTimes(1);
    },
  );

  it('"Not qualified" cannot be saved without a reason, and sends the one that was chosen', async () => {
    const s = await open(Mark);
    s.press(t('leads.mark.notQualified'));
    expect(() => s.press(t('leads.mark.confirmNotQualified'))).toThrow('disabled');
    s.press('No budget');
    s.press(t('leads.mark.confirmNotQualified'));
    await settle();
    expect(phone.api.markLead).toHaveBeenCalledWith(LEAD, {
      projectId: PROJECT,
      to: 'not_qualified',
      reason: 'No budget',
    });
  });

  it('nothing can be saved before a choice', async () => {
    const s = await open(Mark);
    expect(() => s.press(t('leads.mark.save'))).toThrow('disabled');
  });
});
