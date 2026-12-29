import { describe, expect, it } from 'vitest';
import {
  QUALIFICATION_REASON_MAX_LENGTH,
  QUALIFICATION_REASONS_MAX,
} from '../../contracts/qualification.ts';
import {
  addReason,
  nearLimit,
  qualificationChanged,
  qualificationRequest,
  removeReason,
} from './qualification.ts';
import { saveFailure } from './save-failure.ts';
import { websiteChanged, websiteMessage, websiteOk, websiteToSend } from './website.ts';

const id = '00000000-0000-4000-8000-000000000001';
const saved = { mqlDefinition: '', sqlDefinition: '', reasons: ['No budget', 'Duplicate'] };

describe('lead qualification (M17 S2)', () => {
  it('adds a trimmed reason, but never twice ignoring capitals, too long or past the limit', () => {
    expect(addReason(saved.reasons, ' Spam ')).toEqual({
      reasons: ['No budget', 'Duplicate', 'Spam'],
    });
    expect(addReason(saved.reasons, 'no BUDGET')).toEqual({ refused: 'taken' });
    expect(addReason(saved.reasons, '  ')).toEqual({ refused: 'empty' });
    expect(addReason(saved.reasons, 'x'.repeat(QUALIFICATION_REASON_MAX_LENGTH + 1))).toEqual({
      refused: 'long',
    });
    const full = Array.from({ length: QUALIFICATION_REASONS_MAX }, (_, i) => `r${i}`);
    expect(addReason(full, 'one more')).toEqual({ refused: 'cap' });
  });

  it('keeps the last reason', () => {
    expect(removeReason(saved.reasons, 'Duplicate')).toEqual(['No budget']);
    expect(removeReason(['No budget'], 'No budget')).toBeNull();
  });

  it('sees a change, and sends nothing the api would refuse', () => {
    expect(qualificationChanged(saved, { ...saved })).toBe(false);
    expect(qualificationChanged(saved, { ...saved, sqlDefinition: 'x' })).toBe(true);
    expect(qualificationChanged(saved, { ...saved, reasons: ['Duplicate', 'No budget'] })).toBe(
      true,
    );
    expect(qualificationRequest(id, saved)).toEqual({ projectId: id, ...saved });
    expect(qualificationRequest(id, { ...saved, reasons: [] })).toBeNull();
    expect(qualificationRequest(id, { ...saved, mqlDefinition: 'x'.repeat(501) })).toBeNull();
    expect([nearLimit('x'.repeat(449), 500), nearLimit('x'.repeat(450), 500)]).toEqual([
      false,
      true,
    ]);
  });
});

describe('the website (M17 S4)', () => {
  it('takes an https address or nothing', () => {
    expect(websiteOk('')).toBe(true);
    expect(websiteOk(' https://skyline.example ')).toBe(true);
    expect(websiteOk('http://skyline.example')).toBe(false);
    expect(websiteOk('skyline.example')).toBe(false);
    expect(websiteToSend('   ')).toBeNull();
    expect(websiteChanged('', null)).toBe(false);
    expect(websiteChanged('', 'https://a.example')).toBe(true);
  });

  it('says what happened to the icon', () => {
    expect(websiteMessage(null, false)).toBe('cleared');
    expect(websiteMessage('https://a.example', true)).toBe('saved');
    expect(websiteMessage('https://a.example', false)).toBe('savedNoIcon');
  });
});

describe('a failed save', () => {
  it('says nothing for a gone session, alerts when left, goes back on 404, else stays', () => {
    expect(saveFailure(true, 500, true)).toBe('nothing');
    expect(saveFailure(false, 404, false)).toBe('alert');
    expect(saveFailure(false, 404, true)).toBe('back');
    expect(saveFailure(false, 422, true)).toBe('stay');
    expect(saveFailure(false, undefined, true)).toBe('stay');
  });
});
