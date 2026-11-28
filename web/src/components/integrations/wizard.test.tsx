// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import integrations from '../../../messages/en/integrations.json';
import leads from '../../../messages/en/leads.json';
import fixture from '../../../tests/fixtures/hub/all-steps.json';
import type { ConnectStep } from '../../contracts/hub.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { ConnectWizard } from './wizard.tsx';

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
