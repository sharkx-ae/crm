import { beforeEach, describe, expect, it } from 'vitest';
import { integrationsStore } from './integrations-store.ts';

describe('the connectors store', () => {
  beforeEach(() => integrationsStore.clear());

  it('moves its version when something changed, so the lists ask again', () => {
    const before = integrationsStore.get().version;
    integrationsStore.bump();
    expect(integrationsStore.get().version).toBe(before + 1);
  });

  it('keeps the Connections tab and filters, and forgets them at clear', () => {
    integrationsStore.setAttention('all');
    integrationsStore.setFilter({ projectId: 'p', platform: 'meta', status: 'broken' });
    expect(integrationsStore.get().attention).toBe('all');
    expect(integrationsStore.get().filter.platform).toBe('meta');
    integrationsStore.clear();
    expect(integrationsStore.get().attention).toBe('needs');
    expect(integrationsStore.get().filter).toEqual({
      projectId: null,
      platform: null,
      status: null,
    });
  });

  it('clearing also tells the lists to ask again (the next person must not see the last list)', () => {
    const before = integrationsStore.get().version;
    integrationsStore.clear();
    expect(integrationsStore.get().version).toBeGreaterThan(before);
  });
});
