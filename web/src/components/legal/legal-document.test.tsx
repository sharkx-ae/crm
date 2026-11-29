// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import legal from '../../../messages/en/legal.json';
import { type LegalDoc, legalSections } from '../../lib/legal.ts';
import { renderIntl } from '../../test/render.tsx';
import { LegalDocument } from './legal-document.tsx';

type Tree = { [k: string]: string | Tree };
const catalog = legal as unknown as Tree;
const at = (path: string): string | Tree | undefined =>
  path
    .split('.')
    .reduce<string | Tree | undefined>(
      (node, part) => (typeof node === 'object' ? node[part] : undefined),
      catalog,
    );
const t = Object.assign(
  (key: string, values: Record<string, string> = {}) => {
    const text = at(key);
    if (typeof text !== 'string') throw new Error(`missing legal.${key}`);
    return text.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? `{${name}}`);
  },
  { raw: (key: string) => at(key) },
);

const EMAIL = t('contact.email');
const DOCS: LegalDoc[] = ['privacy', 'terms'];

describe('legal catalog', () => {
  it.each(DOCS)(
    '%s: every section has a heading and at least one paragraph or list item',
    (doc) => {
      const sections = legalSections(t, doc, EMAIL);
      expect(sections.length).toBeGreaterThanOrEqual(10);
      for (const s of sections) {
        expect(s.heading, s.id).not.toBe('');
        expect(s.blocks.length, s.id).toBeGreaterThan(0);
      }
      // no placeholder is left unfilled
      const text = JSON.stringify(sections);
      expect(text).not.toMatch(/\{\w+\}/);
    },
  );

  it('privacy covers what Meta and Google check: the read-only promise, data kept, limited use, deletion', () => {
    const text = JSON.stringify(legalSections(t, 'privacy', EMAIL));
    expect(text).toContain('never sends a WhatsApp message');
    expect(text).toContain('Google API Services User Data Policy');
    expect(text).toContain('Limited Use');
    expect(text).toContain('Privacy Request');
    expect(text).toContain(EMAIL);
    const ids = legalSections(t, 'privacy', EMAIL).map((s) => s.id);
    expect(ids).toContain('deletion');
    expect(ids).toContain('retention');
    expect(ids).toContain('cookies');
  });

  it('terms state that the portal only reads WhatsApp and who owns the data', () => {
    const text = JSON.stringify(legalSections(t, 'terms', EMAIL));
    expect(text).toContain('only reads WhatsApp conversations');
    expect(text).toContain('The client owns its data');
  });
});

describe('LegalDocument', () => {
  const sections = legalSections(t, 'privacy', EMAIL);
  const view = () =>
    renderIntl(
      <LegalDocument
        title="Privacy policy"
        updated="Last updated 29 November 2026"
        lead="Lead sentence."
        tocLabel="On this page"
        sections={sections}
      />,
    );

  it('draws one h1, a numbered h2 per section and a contents link to each', () => {
    view();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(sections.length);
    const toc = screen.getByRole('navigation', { name: 'On this page' });
    const links = within(toc).getAllByRole('link');
    expect(links).toHaveLength(sections.length);
    expect(links[0]?.getAttribute('href')).toBe(`#${sections[0]?.id}`);
    expect(document.getElementById('deletion')).not.toBeNull();
  });

  it('groups consecutive list items into one list and uses logical spacing only', () => {
    const { container } = view();
    expect(container.querySelectorAll('ul').length).toBeGreaterThan(5);
    expect(container.innerHTML).not.toMatch(/\b(ml|mr|pl|pr)-\d|text-left|text-right/);
  });
});
