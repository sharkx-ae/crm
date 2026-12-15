// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import common from '../../../messages/en/common.json';
import leads from '../../../messages/en/leads.json';
import { renderIntl } from '../../test/render.tsx';
import { LeadSource } from './lead-source.tsx';

const show = (source: 'website' | 'meta', answers: Record<string, string>) =>
  renderIntl(<LeadSource source={source} answers={answers} />, { extra: { leads, common } });

describe('LeadSource', () => {
  it('shows Google Ads over Website form for a lead with a gclid', () => {
    show('website', { gclid: 'abc' });
    expect(screen.getByText('Google Ads')).toBeTruthy();
    expect(screen.getByText('Website form')).toBeTruthy();
  });

  it('shows an unknown utm_source as typed', () => {
    show('website', { utm_source: 'Mailchimp' });
    expect(screen.getByText('Mailchimp')).toBeTruthy();
  });

  it('shows only the source when there is no tracking value', () => {
    show('website', { name: 'Ada' });
    expect(screen.getByText('Website form')).toBeTruthy();
    expect(screen.queryByText('Google Ads')).toBeNull();
  });

  it('never replaces the source of a platform lead', () => {
    show('meta', { gclid: 'abc' });
    expect(screen.getByText('Meta Lead Ads')).toBeTruthy();
    expect(screen.queryByText('Google Ads')).toBeNull();
  });
});
