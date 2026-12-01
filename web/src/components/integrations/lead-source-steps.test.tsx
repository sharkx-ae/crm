// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
import { LeadSourceMapping, LeadSourceOauth, LeadSourceSelect } from './lead-source-steps.tsx';

vi.mock('../../lib/actions/hub.ts', () => ({
  listChoices: vi.fn(),
  saveChoices: vi.fn(),
  listConnectedForms: vi.fn(),
  readGoogleWebhook: vi.fn(),
}));
vi.mock('../../lib/actions/leads.ts', () => ({ saveFormMapping: vi.fn() }));

const P = '11111111-1111-4111-8111-111111111111';
const F = '22222222-2222-4222-8222-222222222222';
const wrap = (node: React.ReactNode) =>
  renderIntl(<ToastProvider>{node}</ToastProvider>, { extra: { integrations, leads } });
const ok = <T,>(data: T) => ({ ok: true as const, data });

describe('F5/F6 wizard steps', () => {
  it('oauth: the button sends the browser to the platform sign-in', () => {
    const assign = vi.fn();
    Object.defineProperty(window, 'location', { value: { assign }, writable: true });
    wrap(
      <LeadSourceOauth platform="meta" oauthUrl="https://www.facebook.com/dialog/oauth?state=s" />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Continue to/ }));
    expect(assign).toHaveBeenCalledWith('https://www.facebook.com/dialog/oauth?state=s');
  });

  it('oauth: without a url the button stays off', () => {
    wrap(<LeadSourceOauth platform="google" oauthUrl={undefined} />);
    expect(
      (screen.getByRole('button', { name: /Continue to/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('meta select: pick a Page, save it, then its forms appear', async () => {
    vi.mocked(listChoices)
      .mockResolvedValueOnce(
        ok({ choices: [{ id: '1', label: 'Lumiere Page', kind: 'page' as const }] }),
      )
      .mockResolvedValueOnce(
        ok({
          choices: [
            { id: '1', label: 'Lumiere Page', kind: 'page' as const },
            { id: '2', label: 'Botox enquiry', kind: 'form' as const },
          ],
        }),
      );
    vi.mocked(saveChoices).mockResolvedValue(ok({ ok: true as const }));
    const onDone = vi.fn();
    wrap(<LeadSourceSelect projectId={P} platform="meta" onError={vi.fn()} onDone={onDone} />);
    fireEvent.click(await screen.findByLabelText('Lumiere Page'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Botox enquiry')).toBeTruthy();
    expect(saveChoices).toHaveBeenCalledWith({ projectId: P, platform: 'meta', ids: ['1'] });
    fireEvent.click(screen.getByLabelText('Botox enquiry'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(saveChoices).toHaveBeenLastCalledWith({ projectId: P, platform: 'meta', ids: ['2'] });
  });

  it('google select: shows the webhook url and key, saves the customer id', async () => {
    vi.mocked(readGoogleWebhook).mockResolvedValue(
      ok({ url: 'https://api.sharkx.test/webhooks/google', key: 'k'.repeat(43) }),
    );
    vi.mocked(saveChoices).mockResolvedValue(ok({ ok: true as const }));
    const onDone = vi.fn();
    wrap(<LeadSourceSelect projectId={P} platform="google" onError={vi.fn()} onDone={onDone} />);
    expect(await screen.findByDisplayValue('https://api.sharkx.test/webhooks/google')).toBeTruthy();
    expect(screen.getByDisplayValue('k'.repeat(43))).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Google Ads customer ID'), {
      target: { value: '123-456-7890' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(saveChoices).toHaveBeenCalledWith({
      projectId: P,
      platform: 'google',
      ids: ['123-456-7890'],
    });
  });

  it('mapping: one block per form, saved with saveFormMapping', async () => {
    vi.mocked(listConnectedForms).mockResolvedValue(
      ok({
        forms: [
          { id: F, name: 'Botox enquiry', mapping: { full_name: 'name', treatment: 'custom' } },
        ],
      }),
    );
    vi.mocked(saveFormMapping).mockResolvedValue(ok({ ok: true as const }));
    wrap(<LeadSourceMapping projectId={P} platform="meta" onError={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByText('Botox enquiry')).toBeTruthy();
    expect(screen.getByText('treatment')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save fields' }));
    await waitFor(() =>
      expect(saveFormMapping).toHaveBeenCalledWith({
        projectId: P,
        formId: F,
        mapping: { full_name: 'name', treatment: 'custom' },
      }),
    );
  });

  it('mapping: no forms yet says so', async () => {
    vi.mocked(listConnectedForms).mockResolvedValue(ok({ forms: [] }));
    wrap(<LeadSourceMapping projectId={P} platform="google" onError={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByText('Forms appear here after their first lead.')).toBeTruthy();
  });
});
