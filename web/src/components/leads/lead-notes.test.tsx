// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import leads from '../../../messages/en/leads.json';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { LeadNotes } from './lead-notes.tsx';

vi.mock('../../lib/actions/leads.ts', () => ({
  listLeadNotes: vi.fn(async () => ({
    ok: true as const,
    data: {
      notes: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          authorName: 'Aisha',
          text: '<img src=x onerror=alert(1)><script>alert(1)</script>\u202e',
          createdAt: '2026-06-15T12:00:00.000Z',
        },
      ],
    },
  })),
  addLeadNote: vi.fn(),
}));

const P = '11111111-1111-4111-8111-111111111111';
const project = {
  id: P,
  name: 'Lumière Aesthetics',
  city: 'Dubai',
  industry: 'Aesthetic clinic',
  color: '#e70101',
  timezone: 'Asia/Dubai',
};

function wrap(node: ReactNode) {
  return renderIntl(
    <ToastProvider>
      <ProjectProvider value={project}>{node}</ProjectProvider>
    </ToastProvider>,
    { extra: { leads } },
  );
}

describe('LeadNotes XSS', () => {
  it('renders note text escaped (no img/script elements)', async () => {
    wrap(<LeadNotes projectId={P} leadId="22222222-2222-4222-8222-222222222222" />);
    const text = await screen.findByText(/onerror=alert/);
    expect(text.tagName).toBe('BDI');
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect(text.textContent).toContain('<script>alert(1)</script>');
  });
});
