import { afterEach, describe, expect, it, vi } from 'vitest';

// The phone's JavaScript engine (Hermes) has no Intl.supportedValuesOf. The shared contracts are loaded the moment the
// app starts, so one of them calling it at the top level crashed the app on the first real phone. This loads them the
// way Hermes would: with that function missing.
const ID = '00000000-0000-4000-8000-000000000001';
const week = () =>
  [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open: day <= 5, from: '09:00', to: '18:00' }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function loadWithoutSupportedValuesOf() {
  vi.resetModules();
  vi.stubGlobal('Intl', { DateTimeFormat: Intl.DateTimeFormat });
  expect((Intl as { supportedValuesOf?: unknown }).supportedValuesOf).toBeUndefined();
  return import('./contracts/index.ts');
}

describe('shared contracts on an engine without Intl.supportedValuesOf', () => {
  it('load at all (the crash was at import time)', async () => {
    const contracts = await loadWithoutSupportedValuesOf();
    expect(contracts.projectOptionsResponse).toBeDefined();
  });

  it('still accept canonical IANA zones and refuse the forms the rule exists to keep out', async () => {
    const { updateProjectSettingsRequest: schema } = await loadWithoutSupportedValuesOf();
    const ok = (timezone: string) =>
      schema.safeParse({ projectId: ID, timezone, businessHours: week() }).success;
    for (const zone of [
      'Asia/Dubai',
      'Africa/Casablanca',
      'America/Argentina/Buenos_Aires',
      'UTC',
      'Etc/GMT+4',
    ]) {
      expect(ok(zone), zone).toBe(true);
    }
    for (const zone of ['+04:00', 'asia/dubai', 'Dubai', 'Mars/Olympus', '', 'UTC+4']) {
      expect(ok(zone), zone).toBe(false);
    }
  });

  it('parses a client project row as the api sends it', async () => {
    const { projectOptionsResponse } = await loadWithoutSupportedValuesOf();
    const row = {
      id: ID,
      name: 'Acme',
      city: 'Dubai',
      industry: null,
      color: '#5B6CFF',
      timezone: 'Asia/Dubai',
      hasFavicon: false,
      faviconAt: null,
    };
    expect(projectOptionsResponse.safeParse({ options: [row] }).success).toBe(true);
  });
});
