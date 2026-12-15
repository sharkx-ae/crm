// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import common from '../../../messages/en/common.json';
import leads from '../../../messages/en/leads.json';
import { renderIntl } from '../../test/render.tsx';
import { LeadSource } from './lead-source.tsx';

const show = (source: 'website' | 'snapchat', answers: Record<string, string>) =>
  renderIntl(<LeadSource source={source} answers={answers} />, { extra: { leads, common } });

describe('LeadSource', () => {
  it('shows a resolved source like any other', () => {
    show('snapchat', { utm_source: 'snapchat' });
    expect(screen.getByText('Snapchat')).toBeTruthy();
    expect(screen.queryByText('Website form')).toBeNull();
    expect(screen.queryByText('Organic')).toBeNull();
  });

  it('shows an unknown utm_source as typed over Website form', () => {
    show('website', { utm_source: 'Mailchimp' });
    expect(screen.getByText('Mailchimp')).toBeTruthy();
    expect(screen.getByText('Website form')).toBeTruthy();
  });

  it('shows Organic when there is no tracking value', () => {
    show('website', { name: 'Ada' });
    expect(screen.getByText('Organic')).toBeTruthy();
  });
});
