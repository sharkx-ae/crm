// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { resolveTarget } from './target.ts';

function place(el: HTMLElement) {
  el.getBoundingClientRect = () => new DOMRect(8, 8, 40, 24);
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('resolveTarget', () => {
  it('returns the element when it is on the page', async () => {
    const el = document.createElement('a');
    el.dataset.tour = 'rail.clients';
    place(el);
    document.body.append(el);
    await expect(resolveTarget('rail.clients', undefined, 0, 200)).resolves.toBe(el);
  });

  it('uses the fallback when the primary never appears', async () => {
    const rail = document.createElement('a');
    rail.dataset.tour = 'rail.leads';
    place(rail);
    document.body.append(rail);
    await expect(resolveTarget('leads.mark', 'rail.leads', 0, 80)).resolves.toBe(rail);
  });

  it('returns null when neither target is on the page', async () => {
    await expect(resolveTarget('missing', undefined, 0, 80)).resolves.toBeNull();
  });
});
