import { describe, expect, it } from 'vitest';
import { shieldPlan } from './shield-plan.ts';

describe('shieldPlan', () => {
  it('a release build blurs the app switcher snapshot on iOS', () => {
    expect(shieldPlan('ios', false)).toBe('ios-blur');
  });

  it('Android allows screenshots, also in a release build', () => {
    expect(shieldPlan('android', false)).toBe('off');
  });

  it('a development build stays screenshot-able, and a browser has nothing to hide from', () => {
    expect(shieldPlan('ios', true)).toBe('off');
    expect(shieldPlan('android', true)).toBe('off');
    expect(shieldPlan('web', false)).toBe('off');
  });
});
