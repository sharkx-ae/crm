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

// F9a T10: the TikTok connect flow. Same two-part choose step as Meta (an ad account, then its forms), TikTok's own words.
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
const account = { id: '71', label: 'Lumiere Aesthetics', kind: 'account' as const };
const form = { id: '72', label: 'Botox enquiry', kind: 'form' as const };

function open(index = 1) {
  renderIntl(
    <ToastProvider>
      <ConnectWizard
        open
        onOpenChange={vi.fn()}
        projectId={P}
        platform="tiktok"
        meta={null}
        scriptOrigin="https://app.sharkx.test"
        numbers={[]}
        initialSteps={[...LEAD_SOURCE_STEPS]}
        initialIndex={index}
        started={{
          platform: 'tiktok',
          integrationId: '33333333-3333-4333-8333-333333333333',
          steps: [...LEAD_SOURCE_STEPS],
          release: 'fixture',
          connectEnabled: true,
          reasonKey: null,
          oauthUrl: 'https://business-api.tiktok.com/portal/auth?state=s',
        }}
      />
    </ToastProvider>,
    { extra: { integrations, leads } },
  );
}

beforeEach(() => {
  refresh.mockClear();
  vi.mocked(listChoices).mockReset();
  vi.mocked(saveChoices).mockReset();
  vi.mocked(listConnectedForms).mockResolvedValue(
    ok({ forms: [{ id: F, name: 'Botox enquiry', mapping: { 'Full name': 'name' } }] }),
  );
  vi.mocked(saveFormMapping).mockResolvedValue(ok({ ok: true as const }));
});

describe('TikTok wizard stages', () => {
  it('has four stages: sign in, ad account, forms, fields; the ad account is stage 2', async () => {
    vi.mocked(listChoices).mockResolvedValue(ok({ choices: [account] }));
    open();
    const list = await screen.findByRole('list', { name: 'Step 2 of 4' });
    expect(list.querySelectorAll('li')).toHaveLength(4);
    expect(list.querySelector('[aria-current="step"]')?.textContent).toContain('Choose ad account');
    expect(list.textContent).toContain('Sign in');
    expect(list.textContent).toContain('Choose forms');
    expect(list.textContent).toContain('Check fields');
  });

  it('moves to the forms stage once the ad account is saved', async () => {
    vi.mocked(listChoices)
      .mockResolvedValueOnce(ok({ choices: [account] }))
      .mockResolvedValueOnce(ok({ choices: [account, form] }));
    vi.mocked(saveChoices).mockResolvedValue(ok({ ok: true as const }));
    open();
    fireEvent.click(await screen.findByLabelText('Lumiere Aesthetics'));
    fireEvent.click(screen.getByRole('button', { name: 'Connect this ad account' }));
    const list = await screen.findByRole('list', { name: 'Step 3 of 4' });
    expect(list.querySelector('[aria-current="step"]')?.textContent).toContain('Choose forms');
    expect(await screen.findByText('Botox enquiry')).toBeTruthy();
    expect(screen.getByText(/From the ad account/)).toBeTruthy();
  });

  it('the sign-in step names TikTok, never Facebook, and sends the browser to TikTok', () => {
    const assign = vi.fn();
    Object.defineProperty(window, 'location', { value: { assign }, writable: true });
    renderIntl(
      <ToastProvider>
        <LeadSourceOauth
          platform="tiktok"
          oauthUrl="https://business-api.tiktok.com/portal/auth?state=s"
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    expect(screen.getByText(/TikTok ad account/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Facebook|Page/);
    fireEvent.click(screen.getByRole('button', { name: 'Continue to TikTok' }));
    expect(assign).toHaveBeenCalledWith('https://business-api.tiktok.com/portal/auth?state=s');
  });

  it('a saved ad account refreshes the hub at once, so the card turns Connected', async () => {
    vi.mocked(listChoices).mockResolvedValue(ok({ choices: [account] }));
    vi.mocked(saveChoices).mockResolvedValue(ok({ ok: true as const }));
    open();
    fireEvent.click(await screen.findByLabelText('Lumiere Aesthetics'));
    fireEvent.click(screen.getByRole('button', { name: 'Connect this ad account' }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('fields: the existing mapping step works for TikTok forms', async () => {
    open(2);
    expect(await screen.findByText('Botox enquiry')).toBeTruthy();
    expect(listConnectedForms).toHaveBeenCalledWith({ projectId: P, platform: 'tiktok' });
    fireEvent.click(screen.getByRole('button', { name: 'Save fields' }));
    await waitFor(() =>
      expect(saveFormMapping).toHaveBeenCalledWith({
        projectId: P,
        formId: F,
        mapping: { 'Full name': 'name' },
      }),
    );
  });
});

describe('TikTok choose step', () => {
  const wrap = (onDone = vi.fn()) =>
    renderIntl(
      <ToastProvider>
        <LeadSourceSelect projectId={P} platform="tiktok" onError={vi.fn()} onDone={onDone} />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );

  it('picks one ad account, saves it as tiktok, then picks forms and finishes', async () => {
    vi.mocked(listChoices)
      .mockResolvedValueOnce(ok({ choices: [account] }))
      .mockResolvedValueOnce(ok({ choices: [account, form] }));
    vi.mocked(saveChoices).mockResolvedValue(ok({ ok: true as const }));
    const onDone = vi.fn();
    wrap(onDone);
    expect(screen.getByText(integrations.source.tiktok.loadingAccounts)).toBeTruthy();
    fireEvent.click(await screen.findByLabelText('Lumiere Aesthetics'));
    fireEvent.click(screen.getByRole('button', { name: 'Connect this ad account' }));
    fireEvent.click(await screen.findByLabelText('Botox enquiry'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(listChoices).toHaveBeenCalledWith({ projectId: P, platform: 'tiktok' });
    expect(saveChoices).toHaveBeenNthCalledWith(1, {
      projectId: P,
      platform: 'tiktok',
      ids: ['71'],
    });
    expect(saveChoices).toHaveBeenNthCalledWith(2, {
      projectId: P,
      platform: 'tiktok',
      ids: ['72'],
    });
  });

  it('Connect stays off until an ad account is chosen, and says why', async () => {
    vi.mocked(listChoices).mockResolvedValue(ok({ choices: [account] }));
    wrap();
    await screen.findByLabelText('Lumiere Aesthetics');
    const button = screen.getByRole('button', { name: 'Connect this ad account' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(integrations.source.tiktok.needAccount)).toBeTruthy();
  });

  it('no ad account shared: says so in TikTok words, with a way to check again', async () => {
    vi.mocked(listChoices).mockResolvedValue(ok({ choices: [] }));
    wrap();
    expect(await screen.findByText(integrations.source.tiktok.noAccounts)).toBeTruthy();
    expect(screen.getByText(/access to the client project's TikTok ad account/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(listChoices).toHaveBeenCalledTimes(2));
  });

  it('a missing Leads Retrieval permission is explained, not a generic failure', async () => {
    vi.mocked(listChoices).mockResolvedValue(err('leads_permission_missing') as never);
    wrap();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(integrations.source.tiktok.error.loadAccounts);
    expect(alert.textContent).toContain(integrations.reason.leads_permission_missing);
  });

  it('a form already held by another client says so', async () => {
    vi.mocked(listChoices)
      .mockResolvedValueOnce(ok({ choices: [account] }))
      .mockResolvedValueOnce(ok({ choices: [account, form] }));
    vi.mocked(saveChoices)
      .mockResolvedValueOnce(ok({ ok: true as const }))
      .mockResolvedValueOnce(err('form_taken') as never);
    wrap();
    fireEvent.click(await screen.findByLabelText('Lumiere Aesthetics'));
    fireEvent.click(screen.getByRole('button', { name: 'Connect this ad account' }));
    fireEvent.click(await screen.findByLabelText('Botox enquiry'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(integrations.source.tiktok.error.saveForms);
    expect(alert.textContent).toContain(integrations.reason.form_taken);
  });
});
