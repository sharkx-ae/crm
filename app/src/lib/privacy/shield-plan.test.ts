import { describe, expect, it } from 'vitest';
import { shieldPlan } from './shield-plan.ts';

describe('shieldPlan', () => {
  it('release builds hide the app switcher snapshot on both platforms', () => {
    expect(shieldPlan('ios', false)).toBe('ios-blur');
    expect(shieldPlan('android', false)).toBe('android-secure');
  });

  it('a development build stays screenshot-able, and a browser has nothing to hide from', () => {
    expect(shieldPlan('ios', true)).toBe('off');
    expect(shieldPlan('android', true)).toBe('off');
    expect(shieldPlan('web', false)).toBe('off');
  });
});
