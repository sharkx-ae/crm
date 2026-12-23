import { describe, expect, it } from 'vitest';
import { actionFor } from './status.ts';

describe('actionFor', () => {
  it('offers the one action that fits the status, and none when this build cannot receive a push', () => {
    expect(actionFor('off')).toBe('turnOn');
    expect(actionFor('on')).toBe('turnOff');
    expect(actionFor('denied')).toBe('openSettings');
    expect(actionFor('unavailable')).toBeNull();
  });
});
