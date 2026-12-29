import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, OTHER_PROJECT, PROJECT, settle } from '../testing/phone.ts';

const phone = fakePhone();
const { default: WebsiteForm } = await import('../../app/website-form.tsx');

const { default: WebsiteKey } = await import('../../app/website-key.tsx');

const SITE = 'https://client.example.com';
const open = async (answer: () => Promise<unknown>) => {
  phone.api = {
    startWebsiteForm: vi.fn(async () => ({ snippet: { key: 'k1', origins: [SITE] } })),
    saveFormOrigins: vi.fn(answer),
  };
  const screen = phone.show(WebsiteForm);
  await settle();
  return screen;
};
const answered = () => {
  let answer: { ok: (v: unknown) => void; fail: (e: unknown) => void } | undefined;
  const promise = new Promise((ok, fail) => {
    answer = { ok, fail };
  });
  return { promise, ...(answer as NonNullable<typeof answer>) };
};
const SAVE = t('integrations.snippet.save');

describe('saving the site addresses', () => {
  it('a save that fails after the person has left is told, with what did not work', async () => {
    const a = answered();
    const screen = await open(() => a.promise);
    screen.press(SAVE);
    screen.unmount();
    a.fail(new ApiError('INTERNAL', 500));
    await settle();
    expect(phone.alert.mock.calls).toEqual([
      [t('integrations.snippet.title'), t('integrations.snippet.saveFailed')],
    ]);
  });

  it('one that fails while the form is open says so in the form, which can be saved again', async () => {
    const screen = await open(async () => {
      throw new ApiError('INTERNAL', 500);
    });
    screen.press(SAVE);
    await settle();
    expect(screen.text()).toContain(t('integrations.snippet.saveFailed'));
    expect(phone.alert).not.toHaveBeenCalled();
    expect(phone.router.back).not.toHaveBeenCalled();
    screen.press(SAVE);
    expect(phone.api.saveFormOrigins).toHaveBeenCalledTimes(2);
  });

  it('while it saves the list cannot be changed, so the answer overwrites nothing', async () => {
    const a = answered();
    const screen = await open(() => a.promise);
    const trash = t('integrations.snippet.removeSite', { n: 1 });
    const add = t('integrations.snippet.addMore');
    screen.press(SAVE);
    const editable = () => screen.find('TextInput').map((e) => e.props.editable);
    expect(() => screen.press(trash)).toThrow('is disabled');
    expect(() => screen.press(add)).toThrow('is disabled');
    expect(editable()).toEqual([false]);
    a.ok({ key: 'k1', origins: [SITE] });
    await settle();
    expect(editable()).toEqual([true]);
    screen.press(add);
    screen.press(trash);
    expect(screen.find('TextInput').map((e) => e.props.value)).toEqual(['']);
  });

  it('a save that works stays on the form, says so, and does not start the form again (M23-35)', async () => {
    const screen = await open(async () => ({ key: 'k1', origins: [SITE] }));
    screen.press(SAVE);
    await settle();
    expect(phone.toast.mock.calls).toEqual([[t('integrations.snippet.saved')]]);
    expect(phone.api.saveFormOrigins).toHaveBeenCalledWith(PROJECT, [SITE]);
    expect(phone.router.back).not.toHaveBeenCalled();
    expect(phone.api.startWebsiteForm).toHaveBeenCalledTimes(1);
  });
});

describe('a new form key (M23-35)', () => {
  const rotate = async (projectId: string) => {
    const form = await open(async () => undefined);
    phone.api.rotateFormKey = vi.fn(async () => ({
      formId: 'f1',
      key: 'k2',
      origins: [SITE],
      scriptPath: '/forms.js',
    }));
    form.type('https://typed.example.com');
    phone.params = { projectId };
    const sheet = phone.show(WebsiteKey);
    sheet.press(t('integrations.snippet.rotateConfirm'));
    await settle();
    expect(phone.api.rotateFormKey).toHaveBeenCalledWith(projectId);
    expect(phone.router.back).toHaveBeenCalledTimes(1);
    return form;
  };

  it('shows the new script and does not start the form again: that writes one more audit line', async () => {
    const form = await rotate(PROJECT);
    expect(form.text()).toContain('data-key="k2"');
    expect(form.text()).not.toContain('data-key="k1"');
    expect(phone.api.startWebsiteForm).toHaveBeenCalledTimes(1);
  });

  it('keeps the site address that was being typed', async () => {
    const form = await rotate(PROJECT);
    expect(form.find('TextInput').map((e) => e.props.value)).toEqual(['https://typed.example.com']);
  });

  it('never shows the key of another client project', async () => {
    const form = await rotate(OTHER_PROJECT);
    expect(form.text()).toContain('data-key="k1"');
    expect(form.text()).not.toContain('k2');
  });
});
