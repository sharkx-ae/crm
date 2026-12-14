// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import integrations from '../../../messages/en/integrations.json';
import leads from '../../../messages/en/leads.json';
import { listChoices, listConnectedForms, saveChoices } from '../../lib/actions/hub.ts';
import { saveFormMapping } from '../../lib/actions/leads.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { LEAD_SOURCE_STEPS, LeadSourceOauth, LeadSourceSelect } from './lead-source-steps.tsx';
import { ConnectWizard } from './wizard.tsx';

// F9b T9: the LinkedIn and Snapchat connect flow. The same two-part choose step as Meta and TikTok (an ad account, then its
// forms), with each platform's own words. Nothing here names a platform in code: the words come from the catalog.
const refresh = vi.hoisted(() => vi.fn());
vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../../lib/actions/hub.ts', () => ({
  listChoices: vi.fn(),
  saveChoices: vi.fn(),
  listConnectedForms: vi.fn(),
  readGoogleWebhook: vi.fn(),
  saveOrigins: vi.fn(),
  rotateFormKey: vi.fn(),
  startCsvImport: vi.fn(),
  readCsvImport: vi.fn(),
}));
vi.mock('../../lib/actions/leads.ts', () => ({ saveFormMapping: vi.fn() }));

const P = '11111111-1111-4111-8111-111111111111';
const F = '22222222-2222-4222-8222-222222222222';
const ok = <T,>(data: T) => ({ ok: true as const, data });
const err = (reason: string) => ({
  ok: false as const,
  error: { code: 'INTEGRATION_ERROR', details: { reason } },
});
const account = { id: '71', label: 'Falcon Properties', kind: 'account' as const };
const form = { id: '72', label: 'Villa enquiries', kind: 'form' as const };

const CASES = [
  {
    platform: 'linkedin',
    name: 'LinkedIn',
    url: 'https://www.linkedin.com/oauth/v2/authorization?state=s',
    permissionReason: 'linkedin_permission_missing',
    leadLine: /every 15 minutes/,
  },
  {
    platform: 'snapchat',
    name: 'Snapchat',
    url: 'https://accounts.snapchat.com/login/oauth2/authorize?state=s',
    permissionReason: 'snapchat_org_admin_missing',
    leadLine: /as soon as the form is submitted/,
  },
] as const;

beforeEach(() => {
  refresh.mockClear();
  vi.mocked(listChoices).mockReset();
  vi.mocked(saveChoices).mockReset();
  vi.mocked(listConnectedForms).mockResolvedValue(
    ok({ forms: [{ id: F, name: 'Villa enquiries', mapping: { FULL_NAME: 'name' } }] }),
  );
  vi.mocked(saveFormMapping).mockResolvedValue(ok({ ok: true as const }));
});

describe.each(CASES)('$name wizard stages', ({ platform, name, url, leadLine }) => {
  function open(index = 1) {
    renderIntl(
      <ToastProvider>
        <ConnectWizard
          open
          onOpenChange={vi.fn()}
          projectId={P}
          platform={platform}
          meta={null}
          scriptOrigin="https://app.sharkx.test"
          numbers={[]}
          initialSteps={[...LEAD_SOURCE_STEPS]}
          initialIndex={index}
          started={{
            platform,
            integrationId: '33333333-3333-4333-8333-333333333333',
            steps: [...LEAD_SOURCE_STEPS],
            release: 'fixture',
            connectEnabled: true,
            reasonKey: null,
            oauthUrl: url,
          }}
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
  }

  it('has four stages: sign in, ad account, forms, fields; the ad account is stage 2', async () => {
    vi.mocked(listChoices).mockResolvedValue(ok({ choices: [account] }));
    open();
    const list = await screen.findByRole('list', { name: 'Step 2 of 4' });
    expect(list.querySelectorAll('li')).toHaveLength(4);
    expect(list.querySelector('[aria-current="step"]')?.textContent).toContain('Choose ad account');
    expect(list.textContent).toContain('Choose forms');
    expect(list.textContent).toContain('Check fields');
  });

  it('moves to the forms stage once the ad account is saved, and refreshes the hub at once', async () => {
    vi.mocked(listChoices)
      .mockResolvedValueOnce(ok({ choices: [account] }))
      .mockResolvedValueOnce(ok({ choices: [account, form] }));
    vi.mocked(saveChoices).mockResolvedValue(ok({ ok: true as const }));
    open();
    fireEvent.click(await screen.findByLabelText('Falcon Properties'));
    fireEvent.click(screen.getByRole('button', { name: 'Connect this ad account' }));
    const list = await screen.findByRole('list', { name: 'Step 3 of 4' });
    expect(list.querySelector('[aria-current="step"]')?.textContent).toContain('Choose forms');
    expect(await screen.findByText('Villa enquiries')).toBeTruthy();
    expect(screen.getByText(/From the ad account/)).toBeTruthy();
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(saveChoices).toHaveBeenCalledWith({ projectId: P, platform, ids: ['71'] });
  });

  it(`the sign-in step names ${name}, never Facebook, says when leads arrive, and sends the browser there`, () => {
    const assign = vi.fn();
    Object.defineProperty(window, 'location', { value: { assign }, writable: true });
    renderIntl(
      <ToastProvider>
        <LeadSourceOauth platform={platform} oauthUrl={url} />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    expect(screen.getByText(new RegExp(`${name} ad account`))).toBeTruthy();
    expect(screen.getByText(leadLine)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Facebook|Page/);
    fireEvent.click(screen.getByRole('button', { name: `Continue to ${name}` }));
    expect(assign).toHaveBeenCalledWith(url);
  });

  it('fields: the existing mapping step works for its forms', async () => {
    open(2);
    expect(await screen.findByText('Villa enquiries')).toBeTruthy();
    expect(listConnectedForms).toHaveBeenCalledWith({ projectId: P, platform });
    fireEvent.click(screen.getByRole('button', { name: 'Save fields' }));
    await waitFor(() =>
      expect(saveFormMapping).toHaveBeenCalledWith({
        projectId: P,
        formId: F,
        mapping: { FULL_NAME: 'name' },
      }),
    );
  });
});

describe.each(CASES)('$name choose step', ({ platform, name, permissionReason }) => {
  const words = integrations.source[platform];
  const wrap = (onDone = vi.fn()) =>
    renderIntl(
      <ToastProvider>
        <LeadSourceSelect projectId={P} platform={platform} onError={vi.fn()} onDone={onDone} />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );

  it('picks one ad account, saves it, then picks forms and finishes', async () => {
    vi.mocked(listChoices)
      .mockResolvedValueOnce(ok({ choices: [account] }))
      .mockResolvedValueOnce(ok({ choices: [account, form] }));
    vi.mocked(saveChoices).mockResolvedValue(ok({ ok: true as const }));
    const onDone = vi.fn();
    wrap(onDone);
    expect(screen.getByText(words.loadingAccounts)).toBeTruthy();
    fireEvent.click(await screen.findByLabelText('Falcon Properties'));
    fireEvent.click(screen.getByRole('button', { name: 'Connect this ad account' }));
    fireEvent.click(await screen.findByLabelText('Villa enquiries'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(listChoices).toHaveBeenCalledWith({ projectId: P, platform });
    expect(saveChoices).toHaveBeenNthCalledWith(1, { projectId: P, platform, ids: ['71'] });
    expect(saveChoices).toHaveBeenNthCalledWith(2, { projectId: P, platform, ids: ['72'] });
  });

  it('Connect stays off until an ad account is chosen, and says why', async () => {
    vi.mocked(listChoices).mockResolvedValue(ok({ choices: [account] }));
    wrap();
    await screen.findByLabelText('Falcon Properties');
    const button = screen.getByRole('button', { name: 'Connect this ad account' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(words.needAccount)).toBeTruthy();
  });

  it(`no ad account shared: says so in ${name} words, with a way to check again`, async () => {
    vi.mocked(listChoices).mockResolvedValue(ok({ choices: [] }));
    wrap();
    expect(await screen.findByText(words.noAccounts)).toBeTruthy();
    expect(
      screen.getByText(new RegExp(`access to the client project's ${name} ad account`)),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(listChoices).toHaveBeenCalledTimes(2));
  });

  it('a missing role is explained in the platform’s own words, not a generic failure', async () => {
    vi.mocked(listChoices).mockResolvedValue(err(permissionReason) as never);
    wrap();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(words.error.loadAccounts);
    expect(alert.textContent).toContain(
      integrations.reason[permissionReason as keyof typeof integrations.reason],
    );
  });

  it('a form already held by another client says so', async () => {
    vi.mocked(listChoices)
      .mockResolvedValueOnce(ok({ choices: [account] }))
      .mockResolvedValueOnce(ok({ choices: [account, form] }));
    vi.mocked(saveChoices)
      .mockResolvedValueOnce(ok({ ok: true as const }))
      .mockResolvedValueOnce(err('form_taken') as never);
    wrap();
    fireEvent.click(await screen.findByLabelText('Falcon Properties'));
    fireEvent.click(screen.getByRole('button', { name: 'Connect this ad account' }));
    fireEvent.click(await screen.findByLabelText('Villa enquiries'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(words.error.saveForms);
    expect(alert.textContent).toContain(integrations.reason.form_taken);
  });
});
