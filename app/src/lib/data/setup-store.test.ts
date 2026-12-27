import { beforeEach, describe, expect, it } from 'vitest';
import { integrationsStore } from './integrations-store.ts';
import { setupStore } from './setup-store.ts';

describe('the fields drafts', () => {
  beforeEach(() => setupStore.clear());

  it('keeps one mapping per form and changes one question at a time', () => {
    setupStore.load({ f1: { Name: 'name' }, f2: {} });
    setupStore.setTarget('f1', 'Budget', 'notes');
    setupStore.setTarget('f2', 'Phone', 'phone');
    expect(setupStore.get().drafts).toEqual({
      f1: { Name: 'name', Budget: 'notes' },
      f2: { Phone: 'phone' },
    });
  });

  it('remembers which question the sheet is about, and forgets it on load', () => {
    setupStore.choose({ formId: 'f1', question: 'Budget' });
    expect(setupStore.get().pick).toEqual({ formId: 'f1', question: 'Budget' });
    setupStore.load({});
    expect(setupStore.get().pick).toBeNull();
  });

  it('is emptied when the client project changes or the person signs out', () => {
    setupStore.load({ f1: { Name: 'name' } });
    integrationsStore.clear();
    expect(setupStore.get().drafts).toEqual({});
  });
});
