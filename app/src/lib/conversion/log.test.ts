import { describe, expect, it } from 'vitest';
import { leadTitle, logKey, reasonText, stateIcon, stateQuery } from './log.ts';

describe('the reason of a log row', () => {
  it('has words for every code the api writes', () => {
    const codes = {
      'no dataset': 'No Meta dataset set up',
      'no identifier': 'No phone, email or lead id',
      'test lead': 'Test lead',
      'mapping disabled': 'Mapping switched off',
      lead_missing: 'Lead no longer exists',
      attempts_exhausted: 'Gave up after the last attempt',
      event_too_old: 'Too old for Meta (over 7 days)',
      'no google account': 'No Google Ads account set up',
      'no conversion action': 'No Google conversion action set',
      conversion_action_missing: 'Conversion action not found in Google Ads',
      google_revoked: 'Google access was removed',
      google_refused: 'Google refused the sign-in',
      network: 'The platform did not answer',
      unexpected: 'Unexpected error',
      in_flight: 'Being sent now',
    };
    for (const [code, words] of Object.entries(codes)) expect(reasonText(code)).toBe(words);
  });

  it('names an unknown code, and says nothing without one', () => {
    expect(reasonText('http_400_code_100')).toBe('The platform refused it (http_400_code_100)');
    expect(reasonText(null)).toBe('');
  });
});

describe('the mark of a state', () => {
  it('a failed event has the alert icon, not a dot like one that is still waiting', () => {
    expect((['sent', 'failed', 'pending', 'retrying', 'skipped'] as const).map(stateIcon)).toEqual([
      'check',
      'alert',
      null,
      null,
      null,
    ]);
  });
});

describe('the log list', () => {
  it('is one per client project and filter, and All asks with no state', () => {
    expect(new Set([logKey('a', 'all'), logKey('a', 'failed'), logKey('b', 'all')]).size).toBe(3);
    expect(stateQuery('all')).toBeUndefined();
    expect(stateQuery('retrying')).toBe('retrying');
  });

  it('shows a short id for a lead with no name', () => {
    expect(leadTitle({ leadId: '22222222-2222-4222-8222-222222222222', leadName: null })).toBe(
      'Lead 22222222',
    );
  });
});
