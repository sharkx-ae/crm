// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import integrations from '../../../messages/en/integrations.json';
import leads from '../../../messages/en/leads.json';
import {
  listChoices,
  listConnectedForms,
  readGoogleWebhook,
  saveChoices,
} from '../../lib/actions/hub.ts';
import { saveFormMapping } from '../../lib/actions/leads.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { LEAD_SOURCE_STEPS } from './lead-source-steps.tsx';
import { ConnectWizard } from './wizard.tsx';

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

function open(platform: 'meta' | 'google', onOpenChange = vi.fn()) {
  renderIntl(
    <ToastProvider>
      <ConnectWizard
        open
        onOpenChange={onOpenChange}
        projectId={P}
        platform={platform}
        meta={null}
        scriptOrigin="https://app.sharkx.test"
        numbers={[]}
        initialSteps={[...LEAD_SOURCE_STEPS]}
        initialIndex={1}
      />
    </ToastProvider>,
    { extra: { integrations, leads } },
  );
  return onOpenChange;
}

describe('connect flow refreshes the hub data', () => {
  beforeEach(() => {
    refresh.mockClear();
    vi.mocked(saveChoices).mockResolvedValue(ok({ ok: true as const }));
    vi.mocked(listConnectedForms).mockResolvedValue(ok({ forms: [] }));
  });

  it('meta: saving the Page refreshes at once, so the card turns Connected', async () => {
    vi.mocked(listChoices).mockResolvedValue(
      ok({ choices: [{ id: '1', label: 'Lumiere Page', kind: 'page' as const }] }),
    );
    open('meta');
    fireEvent.click(await screen.findByLabelText('Lumiere Page'));
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Save|Connect this Page/ }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('google: saving the customer id refreshes', async () => {
    vi.mocked(readGoogleWebhook).mockResolvedValue(ok({ url: 'https://api.test/w', key: 'k' }));
    open('google');
    fireEvent.change(await screen.findByLabelText('Google Ads customer ID'), {
      target: { value: '123-456-7890' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('saving the fields refreshes and closes the dialog', async () => {
    vi.mocked(listChoices).mockResolvedValue(ok({ choices: [] }));
    vi.mocked(listConnectedForms).mockResolvedValue(
      ok({ forms: [{ id: F, name: 'Botox enquiry', mapping: { full_name: 'name' } }] }),
    );
    vi.mocked(saveFormMapping).mockResolvedValue(ok({ ok: true as const }));
    // Start at the fields step (index 2).
    renderIntl(
      <ToastProvider>
        <ConnectWizard
          open
          onOpenChange={vi.fn()}
          projectId={P}
          platform="meta"
          meta={null}
          scriptOrigin="https://app.sharkx.test"
          numbers={[]}
          initialSteps={[...LEAD_SOURCE_STEPS]}
          initialIndex={2}
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Save fields' }));
    await waitFor(() => expect(saveFormMapping).toHaveBeenCalled());
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('closing the dialog refreshes too', async () => {
    vi.mocked(listChoices).mockResolvedValue(ok({ choices: [] }));
    const onOpenChange = open('meta');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('connect wizard flow', () => {
  beforeEach(() => {
    refresh.mockClear();
    vi.mocked(listChoices).mockResolvedValue(
      ok({ choices: [{ id: '1', label: 'Lumiere Page', kind: 'page' as const }] }),
    );
    vi.mocked(listConnectedForms).mockResolvedValue(
      ok({ forms: [{ id: F, name: 'Botox enquiry', mapping: { full_name: 'name' } }] }),
    );
    vi.mocked(saveFormMapping).mockResolvedValue(ok({ ok: true as const }));
  });

  it('shows numbered stages and marks the current one', async () => {
    open('meta');
    const list = await screen.findByRole('list', { name: 'Step 2 of 4' });
    expect(list.querySelectorAll('li')).toHaveLength(4);
    expect(list.querySelector('[aria-current="step"]')?.textContent).toContain('Choose Page');
  });

  it('Esc closes the dialog at once, at any step (only the Back button goes back)', async () => {
    const onOpenChange = open('meta');
    await screen.findByLabelText('Lumiere Page');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('Back goes to the previous step', async () => {
    open('meta');
    await screen.findByLabelText('Lumiere Page');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: /Continue to Meta Lead Ads/ })).toBeTruthy();
  });

  it('Back at every Meta step: fields → forms → the saved Page (read-only) → sign in, and never saves', async () => {
    vi.mocked(saveChoices).mockReset();
    vi.mocked(listChoices).mockResolvedValue(
      ok({
        choices: [
          { id: '1', label: 'Lumiere Page', kind: 'page' as const, saved: true },
          { id: '2', label: 'Botox enquiry', kind: 'form' as const, saved: true },
        ],
        stage: 'forms' as const,
      }),
    );
    renderIntl(
      <ToastProvider>
        <ConnectWizard
          open
          onOpenChange={vi.fn()}
          projectId={P}
          platform="meta"
          meta={null}
          scriptOrigin="https://app.sharkx.test"
          numbers={[]}
          initialSteps={[...LEAD_SOURCE_STEPS]}
          initialIndex={2}
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    const back = () => fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    const stage = () =>
      screen.getByRole('list', { name: /Step [0-9] of 4/ }).querySelector('[aria-current="step"]')
        ?.textContent;

    await screen.findByRole('button', { name: 'Save fields' });
    expect(stage()).toContain('Check fields');
    back();
    // Choose forms, with what was saved before still ticked.
    const botox = (await screen.findByLabelText(/Botox enquiry/)) as HTMLInputElement;
    expect(botox.checked).toBe(true);
    await waitFor(() => expect(stage()).toContain('Choose forms'));
    back();
    // The Page: read-only, nothing to submit.
    expect(await screen.findByText(integrations.source.pageLocked)).toBeTruthy();
    await waitFor(() => expect(stage()).toContain('Choose Page'));
    back();
    expect(await screen.findByRole('button', { name: /Continue to Meta Lead Ads/ })).toBeTruthy();
    expect(saveChoices).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalledWith(expect.anything());
  });

  it('Continue with this Page goes forward to the forms without calling the api', async () => {
    vi.mocked(saveChoices).mockReset();
    vi.mocked(listChoices).mockResolvedValue(
      ok({
        choices: [
          { id: '1', label: 'Lumiere Page', kind: 'page' as const, saved: true },
          { id: '2', label: 'Botox enquiry', kind: 'form' as const },
        ],
        stage: 'forms' as const,
      }),
    );
    open('meta');
    await screen.findByLabelText(/Botox enquiry/);
    // Back means "to the Page" only once the dialog knows it is on the forms part.
    await waitFor(() =>
      expect(
        screen.getByRole('list', { name: /Step [0-9] of 4/ }).querySelector('[aria-current="step"]')
          ?.textContent,
      ).toContain('Choose forms'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(
      await screen.findByRole('button', { name: integrations.source.continueWithPage }),
    );
    expect(await screen.findByLabelText(/Botox enquiry/)).toBeTruthy();
    expect(saveChoices).not.toHaveBeenCalled();
  });

  it('after the fields are saved: a Done state that closes by itself', async () => {
    const onOpenChange = vi.fn();
    renderIntl(
      <ToastProvider>
        <ConnectWizard
          open
          onOpenChange={onOpenChange}
          projectId={P}
          platform="google"
          meta={null}
          scriptOrigin="https://app.sharkx.test"
          numbers={[]}
          initialSteps={[...LEAD_SOURCE_STEPS]}
          initialIndex={2}
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Save fields' }));
    expect(await screen.findByText('Google is connected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false), { timeout: 4000 });
  });

  it('the Done button closes it at once', async () => {
    const onOpenChange = vi.fn();
    renderIntl(
      <ToastProvider>
        <ConnectWizard
          open
          onOpenChange={onOpenChange}
          projectId={P}
          platform="meta"
          meta={null}
          scriptOrigin="https://app.sharkx.test"
          numbers={[]}
          initialSteps={[...LEAD_SOURCE_STEPS]}
          initialIndex={2}
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Save fields' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
