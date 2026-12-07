// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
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
    expect(screen.getByText(integrations.reason.form_taken)).toBeTruthy();
    // It says who can fix it, and never which client holds the form.
    expect(integrations.reason.form_taken).toMatch(/disconnect it there|SharkX support/);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  // ---- L6 S2 ----------------------------------------------------------------------------------------------------------
  const page = { id: '1', label: 'Falcon Page', kind: 'page' as const };

  it('meta: a Page with no active forms shows "no forms yet", never the Page picker', async () => {
    vi.mocked(listChoices).mockResolvedValueOnce(
      ok({ choices: [{ ...page, saved: true }], stage: 'forms' as const }),
    );
    wrap(<LeadSourceSelect projectId={P} platform="meta" onError={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByText(integrations.source.noForms)).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(saveChoices).not.toHaveBeenCalled();
  });

  it('meta: forms saved before come back ticked and locked, and Save continues without sending anything new to break', async () => {
    vi.mocked(saveChoices).mockReset();
    vi.mocked(saveChoices).mockResolvedValue(ok({ ok: true as const }));
    const onDone = vi.fn();
    vi.mocked(listChoices).mockResolvedValueOnce(
      ok({
        choices: [
          { ...page, saved: true },
          { id: '2', label: 'Botox enquiry', kind: 'form' as const, saved: true },
          { id: '3', label: 'Filler enquiry', kind: 'form' as const },
        ],
        stage: 'forms' as const,
      }),
    );
    wrap(<LeadSourceSelect projectId={P} platform="meta" onError={vi.fn()} onDone={onDone} />);
    const saved = (await screen.findByLabelText(/Botox enquiry/)) as HTMLInputElement;
    expect(saved.checked).toBe(true);
    expect(saved.disabled).toBe(true);
    expect(screen.getByText(integrations.source.alreadyConnected)).toBeTruthy();
    expect((screen.getByLabelText('Filler enquiry') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(saveChoices).toHaveBeenCalledTimes(1);
    expect(vi.mocked(saveChoices).mock.calls[0]?.[0]).toMatchObject({ ids: ['2'] });
  });

  it('meta: Back then a late answer does not move the dialog forward again', async () => {
    let answer: (v: unknown) => void = () => {};
    vi.mocked(saveChoices).mockReset();
    vi.mocked(saveChoices).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }) as never,
    );
    const onDone = vi.fn();
    vi.mocked(listChoices).mockResolvedValueOnce(
      ok({
        choices: [page, { id: '2', label: 'Botox enquiry', kind: 'form' as const }],
        stage: 'forms' as const,
      }),
    );
    const view = wrap(
      <LeadSourceSelect projectId={P} platform="meta" onError={vi.fn()} onDone={onDone} />,
    );
    fireEvent.click(await screen.findByLabelText('Botox enquiry'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    view.unmount(); // the person went Back
    answer(ok({ ok: true as const }));
    await new Promise((r) => setTimeout(r, 20));
    expect(onDone).not.toHaveBeenCalled();
  });

  it('meta: Back to the read-only Page while a save runs: the answer does not jump on to the fields', async () => {
    let answer: (v: unknown) => void = () => {};
    vi.mocked(saveChoices).mockReset();
    vi.mocked(saveChoices).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }) as never,
    );
    const forms = [
      { ...page, saved: true },
      { id: '2', label: 'Botox enquiry', kind: 'form' as const },
    ];
    vi.mocked(listChoices).mockReset();
    vi.mocked(listChoices).mockResolvedValue(ok({ choices: forms, stage: 'forms' as const }));
    const onDone = vi.fn();
    // The wizard keeps this step mounted when Back shows the Page: only `showPage` changes.
    function Harness() {
      const [showPage, setShowPage] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setShowPage(true)}>
            go back
          </button>
          <LeadSourceSelect
            projectId={P}
            platform="meta"
            onError={vi.fn()}
            onDone={onDone}
            showPage={showPage}
          />
        </>
      );
    }
    wrap(<Harness />);
    fireEvent.click(await screen.findByLabelText('Botox enquiry'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'go back' }));
    answer(ok({ ok: true as const }));
    await waitFor(() => expect(listChoices).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(onDone).not.toHaveBeenCalled();
    expect(saveChoices).toHaveBeenCalledTimes(1);
  });

  it('meta: Back from the forms shows the saved Page read-only, and Continue does not call the api', async () => {
    vi.mocked(saveChoices).mockReset();
    const onContinue = vi.fn();
    vi.mocked(listChoices).mockResolvedValueOnce(
      ok({ choices: [{ ...page, saved: true }], stage: 'forms' as const }),
    );
    wrap(
      <LeadSourceSelect
        projectId={P}
        platform="meta"
        onError={vi.fn()}
        onDone={vi.fn()}
        showPage
        onContinueFromPage={onContinue}
      />,
    );
    expect(await screen.findByText('Falcon Page')).toBeTruthy();
    expect(screen.getByText(integrations.source.pageLocked)).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: integrations.source.continueWithPage }));
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(saveChoices).not.toHaveBeenCalled();
  });

  it('meta: with no stored Pages the step offers a fresh sign-in', async () => {
    const onSignIn = vi.fn();
    vi.mocked(listChoices).mockResolvedValueOnce(ok({ choices: [], stage: 'account' as const }));
    wrap(
      <LeadSourceSelect
        projectId={P}
        platform="meta"
        onError={vi.fn()}
        onDone={vi.fn()}
        onSignIn={onSignIn}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: integrations.source.signInAgain }));
    expect(onSignIn).toHaveBeenCalledTimes(1);
  });

  it.each(['signin_expired', 'page_access_lost'])(
    'meta: %s on save says it in plain words and offers a sign-in, not Try again',
    async (reason) => {
      const onSignIn = vi.fn();
      vi.mocked(saveChoices).mockReset();
      vi.mocked(saveChoices).mockResolvedValueOnce(err(reason));
      vi.mocked(listChoices).mockResolvedValueOnce(
        ok({ choices: [page], stage: 'account' as const }),
      );
      wrap(
        <LeadSourceSelect
          projectId={P}
          platform="meta"
          onError={vi.fn()}
          onDone={vi.fn()}
          onSignIn={onSignIn}
        />,
      );
      fireEvent.click(await screen.findByLabelText('Falcon Page'));
      fireEvent.click(screen.getByRole('button', { name: /Connect this Page|Save/ }));
      expect(await screen.findByText(integrations.reason[reason as 'signin_expired'])).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: integrations.source.signInAgain }));
      expect(onSignIn).toHaveBeenCalledTimes(1);
    },
  );

  it.each([['page_role_missing'], ['graph_unavailable'], ['no_pages'], ['subscribe_failed']])(
    'meta: %s on loading has words and a retry',
    async (reason) => {
      vi.mocked(listChoices).mockResolvedValueOnce(err(reason));
      wrap(<LeadSourceSelect projectId={P} platform="meta" onError={vi.fn()} onDone={vi.fn()} />);
      expect(await screen.findByText(integrations.reason[reason as 'no_pages'])).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    },
  );

  it('oauth: with no link, a live button asks for a fresh sign-in once', async () => {
    const onSignIn = vi.fn(() => new Promise<void>(() => {}));
    wrap(<LeadSourceOauth platform="meta" oauthUrl={undefined} onSignIn={onSignIn} />);
    const button = screen.getByRole('button', { name: /Continue to/ });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText(integrations.source.oauth.expired)).toBeTruthy();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onSignIn).toHaveBeenCalledTimes(1);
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
