import { describe, expect, it } from 'vitest';
import type { WaNumber } from '../../contracts/whatsapp.ts';
import { cardShell, layout, themes, typography } from '../../theme/theme.ts';
import { shownPhone } from '../format/phone.ts';
import { t } from '../i18n/index.ts';
import { fontWidth } from '../testing/font-width.ts';
import type { El } from '../testing/hooks.ts';
import { fakePhone } from '../testing/phone.ts';

// M24 S6: the card of one WhatsApp number, and the head it shares with a connector and a Connections row.
const phone = fakePhone();
const { NumberCard } = await import('../../components/integrations/number-card.tsx');
const { ConnectorCard } = await import('../../components/integrations/connector-card.tsx');

const number = (patch: Partial<WaNumber> = {}): WaNumber => ({
  id: '00000000-0000-4000-8000-0000000000b1',
  phoneE164: '+971500000200',
  label: 'Old line',
  syncState: 'none',
  syncPct: 0,
  onboardedAt: '2026-12-01T00:00:00.000Z',
  health: 'connected',
  healthReason: null,
  needsReconnect: false,
  ...patch,
});
const STATES = {
  broken: number({ health: 'broken', healthReason: 'disconnected', needsReconnect: true }),
  'needs attention': number({
    health: 'needs_attention',
    healthReason: 'inactivity',
    needsReconnect: true,
  }),
  connected: number(),
  'not connected': number({
    health: 'not_connected',
    healthReason: 'disconnected_by_user',
    needsReconnect: true,
  }),
} as const;

const show = (n: WaNumber, staff = true) =>
  phone.show(NumberCard, {
    number: n,
    staff,
    offline: false,
    onReconnect: () => {},
    onDisconnect: () => {},
    onDelete: () => {},
  });
type Screen = ReturnType<typeof show>;
const buttons = (s: Screen) =>
  s
    .all()
    .filter((e) => e.type === 'Pressable')
    .map((e) => e.props.accessibilityLabel);
const RECONNECT = t('integrations.whatsapp.computer.reconnect');
const DISCONNECT = t('integrations.disconnect.button');
const DELETE = t('integrations.whatsapp.delete.button');
const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(flat))
    : ((style || {}) as Record<string, unknown>);
/** The head: the name and the pill, on one row. */
const head = (s: Screen) =>
  s.find('View').find((v) => flat(v.props.style).justifyContent === 'space-between') as El;
/** The buttons that take half a row each; alone a button takes it all the same way. */
const halves = (s: Screen) => s.find('View').filter((v) => flat(v.props.style).flex === 1);

describe('the WhatsApp number card', () => {
  it.each([
    ['broken', [RECONNECT, DISCONNECT, DELETE]],
    ['needs attention', [RECONNECT, DISCONNECT, DELETE]],
    ['connected', [DISCONNECT, DELETE]],
    ['not connected', [RECONNECT, DELETE]],
  ] as const)('%s', (state, expected) => {
    const n = STATES[state];
    const s = show(n);
    expect(buttons(s)).toEqual(expected);
    expect(s.text()).toContain(t(`integrations.health.${n.health}`));
    expect(s.text()).toContain(shownPhone(n.phoneE164));
    if (n.healthReason)
      expect(s.text()).toContain(t(`integrations.whatsapp.healthReason.${n.healthReason}`));
  });

  it('a client user sees no Delete, in any state', () => {
    for (const n of Object.values(STATES)) expect(buttons(show(n, false))).not.toContain(DELETE);
    expect(buttons(show(STATES.connected, false))).toEqual([DISCONNECT]);
  });

  it('has the name, then the health at the end of the same line', () => {
    const s = show(STATES.broken);
    expect(flat(head(s).props.style).flexDirection).toBe('row');
    const words = s.words();
    expect(words.indexOf('Old line')).toBeLessThan(words.indexOf(t('integrations.health.broken')));
    expect(words.indexOf(t('integrations.health.broken'))).toBeLessThan(
      words.indexOf(shownPhone('+971500000200')),
    );
  });

  it('writes the number grouped and left to right, once', () => {
    expect(shownPhone('+971500000200')).toBe('\u2066+971 50 000 0200\u2069');
    const unnamed = show(number({ label: null }));
    expect(unnamed.words().filter((w) => w.includes('0200'))).toHaveLength(1);
  });

  it('puts the reason under the number and the progress bar under the history line', () => {
    const s = show(number({ syncState: 'syncing', syncPct: 64, healthReason: 'token_expiring' }));
    const text = s.text();
    expect(text.indexOf('0200')).toBeLessThan(
      text.indexOf(t('integrations.whatsapp.healthReason.token_expiring')),
    );
    const bar = s.all().findIndex((e) => e.props.accessibilityRole === 'progressbar');
    const history = s
      .all()
      .findIndex((e) => String(e.props.children).includes(t('integrations.whatsapp.table.sync')));
    expect(history).toBeGreaterThan(-1);
    expect(bar).toBeGreaterThan(history);
  });

  it('shares one row between Disconnect and Delete, and stacks them with large text', () => {
    expect(halves(show(STATES.connected))).toHaveLength(2);
    expect(halves(show(STATES['not connected']))).toHaveLength(1); // Delete alone takes the row
    phone.fontScale = 2;
    expect(halves(show(STATES.connected))).toHaveLength(0);
    phone.fontScale = 1;
  });
});

describe('the head of a connector and of a Connections row', () => {
  const card = (patch: Record<string, unknown> = {}) =>
    phone.show(ConnectorCard, {
      platform: 'google',
      name: 'Palm Fitness',
      line: 'Google · Last lead 2 h ago',
      status: 'needs_attention',
      onPress: () => {},
      ...patch,
    });

  it('has the name and the health on one line, and the line with the arrow under them', () => {
    const s = card();
    const words = s.words();
    const at = (w: string) => words.indexOf(w);
    expect(at('Palm Fitness')).toBeLessThan(at(t('integrations.health.needs_attention')));
    expect(at(t('integrations.health.needs_attention'))).toBeLessThan(
      at('Google · Last lead 2 h ago'),
    );
    expect(head(s).props.children).toBeDefined();
  });

  it('gives the name line the whole card: the marks stand on the line under it', () => {
    const s = card({ projectPicture: 'PICTURE' });
    // nothing is drawn before the name: no mark takes a column beside it
    const tree = s.all();
    const name = tree.findIndex((e) => e.props.children === 'Palm Fitness');
    const mark = tree.findIndex((e) => e.props['aria-hidden'] === true);
    expect(mark).toBeGreaterThan(name);
    expect(s.words().indexOf('PICTURE')).toBeGreaterThan(
      s.words().indexOf(t('integrations.health.needs_attention')),
    );
  });

  // At 360 wide, normal text size: the widest words a connector or a client project puts beside a health. Measured with
  // the app's own font files, and with the pill's own padding, gap, edge and icon as drawn.
  const bold = fontWidth('node_modules/@expo-google-fonts/manrope/700Bold/Manrope_700Bold.ttf');
  const regular = fontWidth(
    'node_modules/@expo-google-fonts/manrope/400Regular/Manrope_400Regular.ttf',
  );
  it.each(['connected', 'needs_attention', 'broken', 'not_connected'] as const)(
    'no word of a name is broken beside %s at 360',
    (status) => {
      const words = t(`integrations.health.${status}`);
      const s = card({ status, line: null });
      const pill = s.find('View').find((v) => v.props.accessibilityLabel === words) as El;
      const style = flat(pill.props.style);
      const icon = s.find('Svg').find((e) => e.props.width === 16) as El;
      const pillWidth =
        2 * Number(style.paddingHorizontal) +
        2 * Number(style.borderWidth) +
        Number(icon.props.width) +
        Number(style.gap) +
        regular(words, typography.body.fontSize);
      const shell = cardShell(themes.light);
      const room =
        360 -
        2 * layout.screen -
        2 * shell.padding -
        2 * shell.borderWidth -
        pillWidth -
        layout.picture;
      for (const word of ['WhatsApp', 'Snapchat', 'Dermatology', 'International', 'Orthodontics'])
        expect(bold(word, typography.bodyStrong.fontSize), word).toBeLessThanOrEqual(room);
    },
  );
});
