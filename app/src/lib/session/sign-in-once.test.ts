import { describe, expect, it, vi } from 'vitest';
import { t } from '../i18n/index.ts';
import { fakePhone, settle } from '../testing/phone.ts';

const phone = fakePhone();
const { default: SignIn } = await import('../../app/sign-in.tsx');

const open = () => {
  phone.session = { status: 'signedOut' };
  phone.devBypass = true;
  phone.calls = {
    signIn: vi.fn(async () => Promise.reject(new Error('refused'))),
    devSignIn: vi.fn(async () => Promise.reject(new Error('refused'))),
  };
  return phone.show(SignIn);
};

describe('one sign-in per tap (M23-26)', () => {
  it('the Go key pressed twice sends once, and once more after the answer', async () => {
    const s = open();
    s.type('person@example.com', t('auth.signIn.emailLabel'));
    s.type('not-a-real-password', t('auth.signIn.passwordLabel'));
    const go = () => s.find('TextInput').at(-1)?.props.onSubmitEditing as () => void;
    const twice = go();
    twice();
    twice();
    expect(phone.calls.signIn).toHaveBeenCalledTimes(1);
    await settle();
    go()();
    expect(phone.calls.signIn).toHaveBeenCalledTimes(2);
  });

  it('so does the development sign-in', async () => {
    const s = open();
    s.pressTwice(t('auth.dev.staff'));
    expect(phone.calls.devSignIn).toHaveBeenCalledTimes(1);
    await settle();
    s.press(t('auth.dev.client'));
    expect(phone.calls.devSignIn).toHaveBeenCalledTimes(2);
  });
});
