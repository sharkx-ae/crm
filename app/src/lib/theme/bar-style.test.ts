import { describe, expect, it } from 'vitest';
import app from '../../../app.json' with { type: 'json' };
import { barStyle } from './bar-style.ts';

describe('the system bars', () => {
  it('are light on Dark and dark on Light', () => {
    expect(barStyle('dark', false)).toBe('light');
    expect(barStyle('light', false)).toBe('dark');
  });

  it('stay light while the opening animation, which is dark, is on screen', () => {
    expect(barStyle('light', true)).toBe('light');
  });

  it('can change the Android navigation buttons: the system keeps no strip of its own behind them', () => {
    const plugin = app.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-navigation-bar');
    expect(plugin).toEqual(['expo-navigation-bar', { enforceContrast: false, style: 'light' }]);
  });
});
