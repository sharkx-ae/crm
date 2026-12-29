import { expect, it, vi } from 'vitest';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, settle } from '../testing/phone.ts';

// Two fast taps, before the screen is drawn again, send one request (M13 S2). A second new form key would switch off the
// one whose script is on screen; a second Disconnect or Delete would report a failure after the first one worked.
const phone = fakePhone();
const { default: Disconnect } = await import('../../app/integration-disconnect.tsx');
const { default: DeleteNumber } = await import('../../app/number-delete.tsx');
const { default: WebsiteKey } = await import('../../app/website-key.tsx');
const { default: WebsiteForm } = await import('../../app/website-form.tsx');

const form = { key: 'k1', origins: ['https://client.example.com'] };
it.each([
  ['Disconnect', Disconnect, 'disconnectIntegration', 'integrations.disconnect.confirm'],
  ['Delete number', DeleteNumber, 'deleteWaNumber', 'integrations.whatsapp.delete.confirm'],
  ['New form key', WebsiteKey, 'rotateFormKey', 'integrations.snippet.rotateConfirm'],
  ['Site addresses', WebsiteForm, 'saveFormOrigins', 'integrations.snippet.save'],
] as const)('%s', async (_name, Screen, call, button) => {
  phone.params = { projectId: PROJECT, platform: 'google', numberId: 'n1' };
  if (Screen === Disconnect) phone.params = { projectId: PROJECT, platform: 'google' };
  phone.api = {
    startWebsiteForm: async () => ({ snippet: form }),
    waNumbers: async () => ({ numbers: [{ id: 'n1', label: 'Desk', phoneE164: '+971500000001' }] }),
    waNumberDeleteCounts: async () => ({ chats: 1, messages: 1, files: 0, contacts: 1 }),
    [call]: vi.fn(async () => form),
  };
  const s = phone.show(Screen);
  await settle();
  s.pressTwice(t(button));
  await settle();
  expect(phone.api[call]).toHaveBeenCalledTimes(1);
});
