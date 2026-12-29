import { describe, expect, it } from 'vitest';
import type { ContactProfile } from '../../contracts/contacts.ts';
import { t } from '../../lib/i18n/index.ts';
import { SOURCE_CODES } from '../../lib/leads/source.ts';
import { fontWidth } from '../../lib/testing/font-width.ts';
import type { El } from '../../lib/testing/hooks.ts';
import { fakePhone } from '../../lib/testing/phone.ts';
import { layout, typography } from '../../theme/theme.ts';

const phone = fakePhone();
const { ProfileLead } = await import('./profile-lead.tsx');

const lead = {
  id: '00000000-0000-4000-8000-0000000000c1',
  source: 'whatsapp',
  status: 'not_qualified',
  campaign: 'Winter offer',
  answers: {},
  services: null,
  product: null,
  appointmentAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
} as unknown as ContactProfile['leads'][number];

const show = () =>
  phone.show(ProfileLead, {
    lead,
    timeZone: 'Asia/Dubai',
    onPress: () => {},
    edit: { label: 'Edit', onPress: () => {} },
  });
const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(flat))
    : ((style || {}) as Record<string, unknown>);
const headOf = (s: ReturnType<typeof show>) =>
  s.find('View').find((v) => {
    const style = flat(v.props.style);
    return style.flexDirection !== undefined && style.alignItems === 'flex-start';
  }) as El;

// M24 S2: the status of a lead inside a profile stays top end, also beside the pencil at 360.
describe('a lead inside a contact', () => {
  it('has the status on the first line with the source, never wrapping under the facts', () => {
    const style = flat(headOf(show()).props.style);
    expect(style.flexDirection).toBe('row');
    expect(style.flexWrap).toBeUndefined();
    const words = show().words();
    expect(words.indexOf(t('leads.status.not_qualified'))).toBeLessThan(
      words.indexOf('Winter offer'),
    );
  });

  it('keeps the arrow and the pencil level: both 48 high at the bottom of the row', () => {
    const views = show()
      .find('View')
      .map((v) => flat(v.props.style));
    expect(views[0]?.alignItems).toBe('flex-end'); // the pencil, a 48 pt button, at the bottom
    expect(views).toContainEqual(
      expect.objectContaining({ height: 48, justifyContent: 'center', alignSelf: 'flex-end' }),
    );
    expect(views).toContainEqual(expect.objectContaining({ minHeight: 48 }));
  });

  it('stacks them with large text', () => {
    phone.fontScale = 2;
    expect(flat(headOf(show()).props.style).flexDirection).toBe('column');
    phone.fontScale = 1;
  });

  it('breaks no word of a source name beside the longest status at 360', () => {
    const regular = fontWidth(
      'node_modules/@expo-google-fonts/manrope/400Regular/Manrope_400Regular.ttf',
    );
    // screen edges, the card's padding and edge, the pencil's 48; the pill: dot 8, gap 8, padding 24, edge 2; the mark
    const inner = 360 - 2 * layout.screen - 2 * layout.card - 2 - 48;
    const pill = 8 + 8 + 24 + 2 + regular(t('leads.status.not_qualified'), 15);
    const room = inner - pill - layout.icon - 22 - layout.icon;
    const words = SOURCE_CODES.flatMap((code) => t(`leads.sources.${code}`).split(' '));
    for (const word of words)
      expect(regular(word, typography.body.fontSize), word).toBeLessThanOrEqual(room);
  });
});
