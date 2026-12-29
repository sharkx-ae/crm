import { globSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, person } from '../testing/phone.ts';

// R-M19: Cancel, Close, Done and a tap outside a dialog go back once, however fast the taps are.
const phone = fakePhone();
const { useClose } = await import('./use-close.ts');
const { SheetContent } = await import('../../components/layout/sheet.tsx');
const { default: SignOut } = await import('../../app/sign-out.tsx');
const { default: Numbers } = await import('../../app/inbox-numbers.tsx');
const { default: Sort } = await import('../../app/reports-sort.tsx');
const { default: Disconnect } = await import('../../app/integration-disconnect.tsx');

const Way = () => ({ type: 'Pressable', props: { title: 'out', onPress: useClose() } });
const WayTo = () => ({ type: 'Pressable', props: { title: 'out', onPress: useClose('/more') } });

beforeEach(() => {
  vi.useFakeTimers();
  phone.focused = true;
  phone.me = person('manager');
  phone.params = { projectId: PROJECT, platform: 'google' };
  phone.api = { inboxSummary: async () => ({ numbers: [] }) };
});
afterEach(() => {
  vi.useRealTimers();
  phone.router.canGoBack = () => true;
  phone.size = { width: 390, height: 844 };
});

describe('useClose', () => {
  it('two fast taps go back once', () => {
    phone.show(Way).pressTwice('out');
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('works again when the screen is still there: the person chose Stay, or it is shown again', () => {
    const s = phone.show(Way);
    s.press('out');
    vi.advanceTimersByTime(600);
    s.press('out');
    expect(phone.router.back).toHaveBeenCalledTimes(2);
  });

  it('a late tap on a sheet that is on its way out does nothing', () => {
    const s = phone.show(Way);
    s.press('out');
    phone.focused = false;
    vi.advanceTimersByTime(600);
    s.press('out');
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('goes to the given place, once, when there is nothing to go back to', () => {
    phone.router.canGoBack = () => false;
    phone.show(WayTo).pressTwice('out');
    expect(phone.router.replace).toHaveBeenCalledExactlyOnceWith('/more');
    expect(phone.router.back).not.toHaveBeenCalled();
  });
});

describe('the sheets', () => {
  it.each([
    ['Cancel', Disconnect, t('integrations.disconnect.cancel')],
    ['Stay signed in', SignOut, t('account.stay')],
    ['Done', Sort, t('reports.custom.done')],
    ['a choice', Numbers, t('inbox.numbers.all')],
  ])('%s', (_name, Sheet, button) => {
    phone.show(Sheet).pressTwice(button);
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('a tap outside a dialog on a wide screen', () => {
    phone.size = { width: 1000, height: 800 };
    phone.show(SheetContent, { title: 'x', children: null }).pressTwice(t('common.close'));
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });
});

describe('every screen and component', () => {
  const files = globSync('src/{app,components}/**/*.tsx').map((f) => [f, readFileSync(f, 'utf8')]);
  it('no button calls router.back() itself: it uses useClose', () => {
    const direct = /\bon[A-Z]\w*=\{\(\) =>\s*\(?(?:router\.canGoBack\(\)\s*\?\s*)?router\.back\(/;
    expect(files.length).toBeGreaterThan(80);
    expect(files.filter(([, src]) => direct.test(src as string)).map(([f]) => f)).toEqual([]);
  });

  it('router.back() is only left where a save ends or a lock of its own guards it', () => {
    const guarded = /stillOpen\(\)|saveThen\(|useSettingSave\(|alive\.current|useState\(once\)/;
    const open = files.filter(
      ([, src]) => /router\.back\(/.test(src as string) && !guarded.test(src as string),
    );
    expect(open.map(([f]) => f)).toEqual([]);
  });
});
