// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import conversion from '../../../messages/en/conversion.json';
import type { ConversionMappingRow } from '../../contracts/conversion.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { ConversionMappings } from './conversion-mappings.tsx';

type Input = ConversionMappingRow & { projectId: string };
const save = vi.fn(
  async (
    input: Input,
  ): Promise<{ ok: true; data: ConversionMappingRow } | { ok: false; error: { code: string } }> => {
    const { projectId: _p, ...row } = input;
    return { ok: true, data: row };
  },
);
vi.mock('../../lib/actions/conversion.ts', () => ({
  saveConversionMapping: (input: Input) => save(input),
}));
const refresh = vi.fn();
vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh }) }));

const P = '11111111-1111-4111-8111-111111111111';
const initial: ConversionMappingRow[] = [
  { status: 'new', metaEvent: 'Lead', googleEvent: null, enabled: true },
  { status: 'mql', metaEvent: 'Marketing qualified', googleEvent: null, enabled: true },
  { status: 'sql', metaEvent: 'Sales qualified', googleEvent: '111222333', enabled: true },
  { status: 'not_qualified', metaEvent: 'Disqualified', googleEvent: null, enabled: false },
];

const view = () =>
  renderIntl(
    <ToastProvider>
      <ConversionMappings projectId={P} initial={initial} />
    </ToastProvider>,
    { extra: { conversion } },
  );
const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const on = (name: string) => screen.getByRole('switch', { name }).getAttribute('aria-checked');
const saveButton = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

beforeEach(() => {
  save.mockClear();
  refresh.mockClear();
});

describe('ConversionMappings', () => {
  it('shows the four statuses with their events, the Google ids and the switches', () => {
    view();
    const table = screen.getByRole('table', { name: 'Conversion mapping' });
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(input('Meta event for MQL').value).toBe('Marketing qualified');
    expect(input('Google conversion action ID for SQL').value).toBe('111222333');
    expect(on('Send Not qualified')).toBe('false');
    expect(on('Send SQL')).toBe('true');
    expect(saveButton().disabled).toBe(true);
  });

  it('sends only the rows that changed, with an empty field as null', async () => {
    view();
    fireEvent.change(input('Meta event for MQL'), { target: { value: '' } });
    fireEvent.change(input('Google conversion action ID for MQL'), {
      target: { value: ' 444555666 ' },
    });
    fireEvent.click(screen.getByRole('switch', { name: 'Send Not qualified' }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save).toHaveBeenCalledWith({
      projectId: P,
      status: 'mql',
      metaEvent: null,
      googleEvent: '444555666',
      enabled: true,
    });
    expect(save).toHaveBeenCalledWith({
      projectId: P,
      status: 'not_qualified',
      metaEvent: 'Disqualified',
      googleEvent: null,
      enabled: true,
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(await screen.findByText('Mapping saved')).toBeTruthy();
  });

  it('refuses a Google id that is not digits and a Meta event with markup, without calling the api', () => {
    view();
    fireEvent.change(input('Google conversion action ID for SQL'), {
      target: { value: 'lead_qualified' },
    });
    fireEvent.change(input('Meta event for New'), { target: { value: '<b>x</b>' } });
    fireEvent.click(saveButton());
    expect(save).not.toHaveBeenCalled();
    expect(input('Google conversion action ID for SQL').getAttribute('aria-invalid')).toBe('true');
    expect(input('Meta event for New').getAttribute('aria-invalid')).toBe('true');
  });

  it('keeps the edit when the api refuses it, and does not refresh', async () => {
    save.mockResolvedValueOnce({ ok: false, error: { code: 'FORBIDDEN' } });
    view();
    fireEvent.click(screen.getByRole('switch', { name: 'Send MQL' }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(saveButton().disabled).toBe(false)); // the button is back after the attempt
    expect(refresh).not.toHaveBeenCalled();
    expect(on('Send MQL')).toBe('false');
  });
});
