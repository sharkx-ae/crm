import { describe, expect, it } from 'vitest';
import {
  displayColor,
  INK,
  initials,
  onColor,
  PROJECT_COLORS,
  projectColor,
  WHITE,
} from './avatar.ts';

describe('initials', () => {
  it.each([
    ['Lumière Aesthetics', 'LA'],
    ['Nova Skin', 'NS'],
    ['Pearl', 'P'],
    ['  oasis   fit studio ', 'OF'],
    ['Dr. Lina Haddad', 'DL'],
    ['Falcon & Sons', 'FS'],
  ])('%s → %s', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });

  it('works for Arabic names and falls back to ? for nothing', () => {
    expect(initials('لينا حداد')).toBe('لح');
    expect(initials('')).toBe('?');
    expect(initials('   ')).toBe('?');
  });
});

describe('onColor', () => {
  it('uses white on the dark palette colours', () => {
    for (const hex of ['#292b6f', '#07081f']) expect(onColor(hex)).toBe(WHITE);
  });

  it('uses Deep Void on Blue, Violet, Rose and Mist, where white would fail AA', () => {
    for (const hex of ['#5b6cff', '#a07cf8', '#f287b7', '#e6e5ff', '#fffeff'])
      expect(onColor(hex)).toBe(INK);
  });
});

describe('projectColor', () => {
  it('cycles through the five palette colours', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(projectColor)).toEqual([
      ...PROJECT_COLORS,
      '#5B6CFF',
      '#A07CF8',
    ]);
  });

  it('never throws on a negative index', () => {
    expect(projectColor(-1)).toBe('#292B6F');
  });
});

describe('displayColor', () => {
  it('shows a client stored with a SHARKX colour as the palette colour in the same position', () => {
    const legacy = ['#e70101', '#1c0f0f', '#776f6f', '#f16767', '#a49f9f'];
    expect(legacy.map(displayColor)).toEqual([...PROJECT_COLORS]);
    expect(displayColor('#E70101')).toBe(PROJECT_COLORS[0]);
  });

  it('leaves a palette colour, or any other colour, as it is', () => {
    expect(displayColor('#5b6cff')).toBe('#5b6cff');
    expect(displayColor('#123456')).toBe('#123456');
  });
});
