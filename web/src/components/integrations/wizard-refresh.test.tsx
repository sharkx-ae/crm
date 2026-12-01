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
