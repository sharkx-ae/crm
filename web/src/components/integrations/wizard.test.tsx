// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import integrations from '../../../messages/en/integrations.json';
import leads from '../../../messages/en/leads.json';
import fixture from '../../../tests/fixtures/hub/all-steps.json';
import type { ConnectStep } from '../../contracts/hub.ts';
import { readCsvImport, saveOrigins, startCsvImport } from '../../lib/actions/hub.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { ConnectWizard } from './wizard.tsx';

const scriptProps: { nonce?: string; onReady?: () => void } = {};
const connectProps: Record<string, unknown> = {};

vi.mock('next/script', () => ({
  default: (props: { nonce?: string; onReady?: () => void }) => {
    scriptProps.nonce = props.nonce;
    scriptProps.onReady = props.onReady;
    useEffect(() => {
      props.onReady?.();
    }, [props.onReady]);
    return null;
  },
}));
vi.mock('../../lib/actions/whatsapp.ts', () => ({ connectWhatsApp: vi.fn() }));
vi.mock('./whatsapp-connect.tsx', async () => {
  const actual =
    await vi.importActual<typeof import('./whatsapp-connect.tsx')>('./whatsapp-connect.tsx');
  return {
    ...actual,
    WhatsAppConnect: (props: Parameters<typeof actual.WhatsAppConnect>[0]) => {
      Object.assign(connectProps, props);
      return actual.WhatsAppConnect(props);
    },
  };
});
vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../../lib/actions/hub.ts', () => ({
  startConnect: vi.fn(),
  saveOrigins: vi.fn(),
  rotateFormKey: vi.fn(),
  startCsvImport: vi.fn(),
  readCsvImport: vi.fn(),
}));

const steps = fixture.steps as ConnectStep[];
const P = '11111111-1111-4111-8111-111111111111';

function renderAt(index: number) {
  return renderIntl(
    <ToastProvider>
      <ConnectWizard
        open
        onOpenChange={vi.fn()}
        projectId={P}
        platform="csv"
        meta={null}
        scriptOrigin="https://app.sharkx.test"
        numbers={[]}
        initialSteps={steps}
        initialIndex={index}
      />
    </ToastProvider>,
    { extra: { integrations, leads } },
  );
}

describe('connect wizard', () => {
  it.each(steps.map((step, index) => [step.kind, index] as const))(
    'shows the %s step',
    (_kind, index) => {
      renderAt(index);
      const step = steps[index];
      if (!step) throw new Error('missing step');
      const key = step.labelKey.split('.').slice(1);
      let node: unknown = integrations.wizard;
      for (const part of key) node = (node as Record<string, unknown>)[part];
      expect(screen.getByText(String(node))).toBeTruthy();
    },
  );

  it('pastes a script for every form on the page', () => {
    const key = 'a'.repeat(43);
    renderIntl(
      <ToastProvider>
        <ConnectWizard
          open
          onOpenChange={vi.fn()}
          projectId={P}
          platform="website"
          meta={null}
          scriptOrigin="https://app.sharkx.test"
          numbers={[]}
          initialSteps={[{ kind: 'snippet', labelKey: 'wizard.step.snippet' }]}
          started={{
            platform: 'website',
            integrationId: '22222222-2222-4222-8222-222222222222',
            steps: [{ kind: 'snippet', labelKey: 'wizard.step.snippet' }],
            release: 'live',
            connectEnabled: true,
            reasonKey: null,
            snippet: {
              formId: '33333333-3333-4333-8333-333333333333',
              key,
              origins: ['https://clinic.test'],
            },
          }}
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    const box = screen.getByRole('textbox', { name: integrations.snippet.script });
    const value = box instanceof HTMLTextAreaElement ? box.value : '';
    expect(value).toContain(`data-key="${key}"`);
    expect(value).not.toContain('data-form');
    expect(screen.getByText(/every form/)).toBeTruthy();
  });

  it('keeps reading a CSV import until it finishes', async () => {
    const uploadId = '44444444-4444-4444-8444-444444444444';
    const summary = { created: 2, merged: 1, skipped: 3, already: 4 };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              uploadId,
              headers: ['Name', 'Phone', 'Email', 'Notes'],
              sample: ['Ada', '+971501234567', 'ada@example.com', 'hi'],
              suggested: { Name: 'name' },
              rowCount: 1,
            }),
            { status: 200 },
          ),
      ),
    );
    vi.mocked(startCsvImport).mockResolvedValue({
      ok: true,
      data: {
        uploadId,
        status: 'running',
        rowCount: 1,
        summary: { created: 0, merged: 0, skipped: 0, already: 0 },
        skips: [],
      },
    });
    let reads = 0;
    vi.mocked(readCsvImport).mockImplementation(async () => {
      reads += 1;
      const done = reads >= 13;
      return {
        ok: true,
        data: {
          uploadId,
          status: done ? 'done' : 'running',
          rowCount: 1,
          summary: done ? summary : { created: 0, merged: 0, skipped: 0, already: 0 },
          skips: [],
        },
      };
    });
    const close = vi.fn();
    renderIntl(
      <ToastProvider>
        <ConnectWizard
          open
          onOpenChange={close}
          projectId={P}
          platform="csv"
          meta={null}
          scriptOrigin="https://app.sharkx.test"
          numbers={[]}
          initialSteps={[
            { kind: 'upload', labelKey: 'wizard.step.upload' },
            { kind: 'mapping', labelKey: 'wizard.step.mapping' },
          ]}
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    fireEvent.change(screen.getByLabelText(integrations.csv.file), {
      target: { files: [new File(['name\nAda'], 'leads.csv', { type: 'text/csv' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: integrations.csv.upload }));
    await screen.findByRole('button', { name: integrations.csv.start });
    vi.useFakeTimers();
    try {
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: integrations.csv.start }));
        await vi.advanceTimersByTimeAsync(40_000);
      });
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
    // The mapping the api found is used as it is (no template check, no mapping screen).
    expect(vi.mocked(startCsvImport).mock.calls[0]?.[0]).toMatchObject({
      projectId: P,
      uploadId,
      mapping: { Name: 'name' },
    });
    // A clean import says what it did in a message and closes the dialog.
    expect(screen.getAllByText('Created 2, joined 1, and skipped 3.').length).toBeGreaterThan(0);
    expect(close).toHaveBeenCalledWith(false);
  });

  it('sends any file as raw bytes, and says why the api refused it', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { code: 'VALIDATION', details: { reason: 'no_contact_column' } } }),
          { status: 422 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderIntl(
      <ToastProvider>
        <ConnectWizard
          open
          onOpenChange={vi.fn()}
          projectId={P}
          platform="csv"
          meta={null}
          scriptOrigin="https://app.sharkx.test"
          numbers={[]}
          initialSteps={[
            { kind: 'upload', labelKey: 'wizard.step.upload' },
            { kind: 'mapping', labelKey: 'wizard.step.mapping' },
          ]}
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    expect(screen.getByRole('button', { name: 'Download CSV template' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(integrations.csv.file), {
      target: {
        files: [
          new File(['First Name,Title,Campaign\nAda'], 'leads.xlsx', {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          }),
        ],
      },
    });
    fireEvent.click(screen.getByRole('button', { name: integrations.csv.upload }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(integrations.csv.problem.title);
    expect(alert.textContent).toContain(integrations.csv.problem.no_contact_column);
    expect(screen.queryByRole('button', { name: integrations.csv.start })).toBeNull();
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)['content-type']).toBe(
      'application/octet-stream',
    );
    vi.unstubAllGlobals();
  });

  it('takes several site addresses, one input each: Enter moves on, Add another site appends', async () => {
    vi.mocked(saveOrigins).mockClear();
    vi.mocked(saveOrigins).mockResolvedValue({
      ok: true,
      data: {
        formId: '33333333-3333-4333-8333-333333333333',
        key: 'b'.repeat(43),
        origins: ['https://clinic.test', 'https://shop.test'],
        scriptPath: '/forms.js',
      },
    });
    renderIntl(
      <ToastProvider>
        <ConnectWizard
          open
          onOpenChange={vi.fn()}
          projectId={P}
          platform="website"
          meta={null}
          scriptOrigin="https://app.sharkx.test"
          numbers={[]}
          initialSteps={[{ kind: 'snippet', labelKey: 'wizard.step.snippet' }]}
          started={{
            platform: 'website',
            integrationId: '22222222-2222-4222-8222-222222222222',
            steps: [{ kind: 'snippet', labelKey: 'wizard.step.snippet' }],
            release: 'live',
            connectEnabled: true,
            reasonKey: null,
            snippet: {
              formId: '33333333-3333-4333-8333-333333333333',
              key: 'b'.repeat(43),
              origins: ['https://clinic.test'],
            },
          }}
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    const first = screen.getByLabelText('Site address 1');
    expect((first as HTMLInputElement).value).toBe('https://clinic.test');
    // Enter on the last, filled address opens the next input.
    fireEvent.keyDown(first, { key: 'Enter' });
    const second = await screen.findByLabelText('Site address 2');
    fireEvent.change(second, { target: { value: ' https://shop.test ' } });
    // An empty last row cannot be followed by another; a blank row is not sent.
    expect(
      (screen.getByRole('button', { name: 'Add another site' }) as HTMLButtonElement).disabled,
    ).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Add another site' }));
    await screen.findByLabelText('Site address 3');
    fireEvent.click(screen.getByRole('button', { name: integrations.snippet.save }));
    await waitFor(() =>
      expect(saveOrigins).toHaveBeenCalledWith({
        projectId: P,
        origins: ['https://clinic.test', 'https://shop.test'],
      }),
    );
  });

  it('shows the platform-role sentence when a step is refused', async () => {
    vi.mocked(saveOrigins).mockResolvedValue({
      ok: false,
      error: { code: 'FORBIDDEN', details: { reason: 'platform_role' } },
    });
    renderIntl(
      <ToastProvider>
        <ConnectWizard
          open
          onOpenChange={vi.fn()}
          projectId={P}
          platform="website"
          meta={null}
          scriptOrigin="https://app.sharkx.test"
          numbers={[]}
          initialSteps={[{ kind: 'snippet', labelKey: 'wizard.step.snippet' }]}
          started={{
            platform: 'website',
            integrationId: '22222222-2222-4222-8222-222222222222',
            steps: [{ kind: 'snippet', labelKey: 'wizard.step.snippet' }],
            release: 'live',
            connectEnabled: true,
            reasonKey: null,
            snippet: {
              formId: '33333333-3333-4333-8333-333333333333',
              key: 'b'.repeat(43),
              origins: ['https://clinic.test'],
            },
          }}
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    fireEvent.click(screen.getByRole('button', { name: integrations.snippet.save }));
    expect(
      await screen.findByText(
        'You need to be an admin on that platform (Facebook Page, Google Ads, or Snapchat organization) before this connection can finish.',
      ),
    ).toBeTruthy();
  });

  it('mounts WhatsApp connect on the QR step when Meta is configured', async () => {
    const fb = { init: vi.fn(), login: vi.fn() };
    Object.assign(window, { FB: fb });
    renderIntl(
      <ToastProvider>
        <ConnectWizard
          open
          onOpenChange={vi.fn()}
          projectId={P}
          platform="whatsapp"
          meta={{ appId: '123', configId: '456', graphVersion: 'v27.0' }}
          nonce="nonce-1"
          scriptOrigin="https://app.sharkx.test"
          numbers={[]}
          initialSteps={[{ kind: 'qr', labelKey: 'wizard.step.qr' }]}
        />
      </ToastProvider>,
      { extra: { integrations, leads } },
    );
    expect(await screen.findByRole('button', { name: integrations.whatsapp.connect })).toBeTruthy();
    expect(screen.getByText(integrations.wizard.qrHistory)).toBeTruthy();
    expect(connectProps).toMatchObject({
      projectId: P,
      appId: '123',
      configId: '456',
      graphVersion: 'v27.0',
      nonce: 'nonce-1',
    });
    expect(typeof connectProps.onConnected).toBe('function');
    expect(scriptProps.nonce).toBe('nonce-1');
    expect(fb.init).toHaveBeenCalledWith({ appId: '123', xfbml: false, version: 'v27.0' });
  });

  it('an oauth close returns to the first step', () => {
    renderAt(2);
    const close = screen
      .getAllByRole('button', { name: integrations.wizard.close })
      .find((button) => button.textContent === integrations.wizard.close);
    if (!close) throw new Error('missing close');
    fireEvent.click(close);
    expect(screen.getByText(integrations.wizard.step.upload)).toBeTruthy();
  });
});
