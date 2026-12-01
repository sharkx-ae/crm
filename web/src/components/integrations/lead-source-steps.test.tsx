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
    fireEvent.click(screen.getByRole('button', { name: 'Connect this Page' }));
    expect(await screen.findByText('Botox enquiry')).toBeTruthy();
    expect(saveChoices).toHaveBeenCalledWith({ projectId: P, platform: 'meta', ids: ['1'] });
    fireEvent.click(screen.getByLabelText('Botox enquiry'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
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

  const err = (reason: string) => ({
    ok: false as const,
    error: { code: 'BAD_GATEWAY', details: { reason } } as never,
  });
  const twoForms = {
    choices: [
      { id: '1', label: 'Lumiere Page', kind: 'page' as const },
      { id: '2', label: 'Botox enquiry', kind: 'form' as const },
      { id: '3', label: 'Filler enquiry', kind: 'form' as const },
    ],
  };

  it('meta: Save stays off until a Page is chosen, and says why', async () => {
    vi.mocked(listChoices).mockResolvedValueOnce(
      ok({ choices: [{ id: '1', label: 'Lumiere Page', kind: 'page' as const }] }),
    );
    wrap(<LeadSourceSelect projectId={P} platform="meta" onError={vi.fn()} onDone={vi.fn()} />);
    const save = await screen.findByRole('button', { name: 'Connect this Page' });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Choose a Page to continue.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Lumiere Page'));
    expect((save as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText('Choose a Page to continue.')).toBeNull();
  });

  it('meta forms: select all, a count, and Save follows the choice', async () => {
    vi.mocked(listChoices).mockResolvedValueOnce(ok(twoForms));
    wrap(<LeadSourceSelect projectId={P} platform="meta" onError={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByText('0 of 2 selected')).toBeTruthy();
    expect(screen.getByText('Choose at least one form to continue.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Select all (2)'));
    expect(screen.getByText('2 of 2 selected')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Botox enquiry'));
    expect(screen.getByText('1 of 2 selected')).toBeTruthy();
    const all = screen.getByLabelText('Select all (2)') as HTMLInputElement;
    expect(all.indeterminate).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Save and continue' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('meta: Pages that fail to load are not reported as "no Page", and Try again retries', async () => {
    vi.mocked(listChoices)
      .mockResolvedValueOnce(err('graph_unavailable'))
      .mockResolvedValueOnce(
        ok({ choices: [{ id: '1', label: 'Lumiere Page', kind: 'page' as const }] }),
      );
    wrap(<LeadSourceSelect projectId={P} platform="meta" onError={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByText('We could not load your Facebook Pages.')).toBeTruthy();
    expect(screen.getByText(/Facebook is not responding right now/)).toBeTruthy();
    expect(screen.queryByText('No Page was found for that Facebook account.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Lumiere Page')).toBeTruthy();
  });

  it('meta: a Page that saved but whose forms fail says so, not "no Page"', async () => {
    vi.mocked(listChoices)
      .mockResolvedValueOnce(
        ok({ choices: [{ id: '1', label: 'Lumiere Page', kind: 'page' as const }] }),
      )
      .mockResolvedValueOnce(err('graph_unavailable'))
      .mockResolvedValueOnce(ok(twoForms));
    vi.mocked(saveChoices).mockResolvedValue(ok({ ok: true as const }));
    wrap(<LeadSourceSelect projectId={P} platform="meta" onError={vi.fn()} onDone={vi.fn()} />);
    fireEvent.click(await screen.findByLabelText('Lumiere Page'));
    fireEvent.click(screen.getByRole('button', { name: 'Connect this Page' }));
    expect(
      await screen.findByText('The Page is connected, but we could not load its lead forms.'),
    ).toBeTruthy();
    expect(screen.queryByText(/No Page was found/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Botox enquiry')).toBeTruthy();
  });

  it('meta: a refused save says why and offers Try again', async () => {
    vi.mocked(listChoices).mockResolvedValueOnce(ok(twoForms));
    vi.mocked(saveChoices).mockResolvedValueOnce(err('form_taken'));
    wrap(<LeadSourceSelect projectId={P} platform="meta" onError={vi.fn()} onDone={vi.fn()} />);
    fireEvent.click(await screen.findByLabelText('Botox enquiry'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    expect(await screen.findByText('We could not save your forms.')).toBeTruthy();
    expect(screen.getByText('That form is already connected to another client.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('google: the customer id must have 10 digits, and says so', async () => {
    vi.mocked(readGoogleWebhook).mockResolvedValue(ok({ url: 'https://api.test/w', key: 'k' }));
    wrap(<LeadSourceSelect projectId={P} platform="google" onError={vi.fn()} onDone={vi.fn()} />);
    const save = await screen.findByRole('button', { name: 'Save and continue' });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Enter the 10-digit customer ID to continue.')).toBeTruthy();
    const input = screen.getByLabelText('Google Ads customer ID');
    fireEvent.change(input, { target: { value: '12345' } });
    fireEvent.blur(input);
    expect(screen.getAllByText(/10 digits/).length).toBeGreaterThan(0);
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: '1234567890' } });
    expect((save as HTMLButtonElement).disabled).toBe(false);
  });

  it('mapping: a load failure is an error with Try again, not "forms appear after their first lead"', async () => {
    vi.mocked(listConnectedForms)
      .mockResolvedValueOnce(err('graph_unavailable'))
      .mockResolvedValueOnce(ok({ forms: [] }));
    wrap(<LeadSourceMapping projectId={P} platform="meta" onError={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByText('We could not load the forms to check.')).toBeTruthy();
    expect(screen.queryByText('Forms appear here after their first lead.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Forms appear here after their first lead.')).toBeTruthy();
  });
});
