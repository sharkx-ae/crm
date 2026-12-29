import { describe, expect, it } from 'vitest';
import { t } from '../../lib/i18n/index.ts';
import { fakePhone } from '../../lib/testing/phone.ts';
import { MAX_FONT_SCALE, typography } from '../../theme/theme.ts';

const phone = fakePhone();
const { ChatTitle } = await import('./chat-title.tsx');

const NAME = 'Layla';
const NUMBER = '+971 50 000 0000';
const TO = t('inbox.thread.to', { number: 'Front desk' });
const HEADER = 44; // the lowest system header: an iPhone's

type Line = {
  style: ({ lineHeight?: number } | undefined)[];
  maxFontSizeMultiplier: number;
};
const title = (fontScale: number, props: object = {}) => {
  phone.fontScale = fontScale;
  const s = phone.show(ChatTitle, { name: NAME, phone: NUMBER, toNumber: 'Front desk', ...props });
  const height = s
    .find('RNText')
    .map((e) => e.props as unknown as Line)
    .reduce((sum, line) => {
      const own = line.style.reduce<number>(
        (h, x) => x?.lineHeight ?? h,
        typography.body.lineHeight,
      );
      return sum + own * Math.min(fontScale, line.maxFontSizeMultiplier);
    }, 0);
  return { words: s.words(), height, spoken: s.find('View')[0]?.props.accessibilityLabel };
};

describe('the chat title in the system header (M23-34)', () => {
  it.each([1, 1.15, 1.3, MAX_FONT_SCALE, 3])('fits a 44 pt header at text size × %s', (scale) => {
    expect(title(scale).height).toBeLessThanOrEqual(HEADER);
  });

  it.each([1, 1.3, MAX_FONT_SCALE])(
    'fits the 32 pt header of a phone on its side at text size × %s',
    (scale) => {
      phone.size = { width: 844, height: 390 };
      const { height, words } = title(scale);
      phone.size = { width: 390, height: 844 };
      expect(height).toBeLessThanOrEqual(32);
      expect(words).toEqual([NAME, `${NUMBER} · ${TO}`]);
    },
  );

  it('has the name, the phone number and our number under each other at the usual size', () => {
    expect(title(1).words).toEqual([NAME, NUMBER, TO]);
    expect(title(1, { phone: null }).words).toEqual([NAME, TO]);
  });

  it('puts both numbers on one line with larger text, and still says all three', () => {
    expect(title(2).words).toEqual([NAME, `${NUMBER} · ${TO}`]);
    expect(title(2, { toNumber: null }).words).toEqual([NAME, NUMBER]);
    expect(title(2).spoken).toBe(`${NAME}. ${NUMBER}. ${TO}`);
  });
});
