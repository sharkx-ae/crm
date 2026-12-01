import { afterEach, describe, expect, it } from 'vitest';
import { answers, fakeMeta } from '../../../tests/fixtures/meta-capi/responses.ts';
import { capiTestCodeOf } from '../../lib/env.ts';
import { GraphError, setGraphFetch, setGraphTimeout } from '../whatsapp/graph.ts';
import {
  buildEvent,
  buildUserData,
  classify,
  normaliseEmail,
  normalisePhoneDigits,
  postEvent,
  sha256Hex,
} from './meta-capi.ts';

// Hand-built fixtures (tests/fixtures/meta-capi/README.md): fake numbers and ids only.
const TOKEN = 'EAAFAKE-dataset-token-0123456789';
const cfg = { graphVersion: 'v27.0' };
const event = buildEvent({
  eventName: 'Lead',
  eventId: '11111111-1111-4111-8111-111111111111',
  changedAt: new Date('2026-11-01T10:00:00.900Z'),
  userData: { em: ['x'] },
});

afterEach(() => {
  setGraphFetch(undefined);
  setGraphTimeout(undefined);
});

describe('hashing vectors', () => {
  it('normalises an email (trim, lowercase) before sha256', () => {
    expect(normaliseEmail('  A@B.com ')).toBe('a@b.com');
    // sha256 of the normalised value, computed with an independent tool (node:crypto in a shell)
    expect(sha256Hex(normaliseEmail('  A@B.com ') as string)).toBe(
      'fb98d44ad7501a959f3f4f4a3f004fe2d9e581ea6207e218c4b02c08a4d75adf',
    );
    expect(normaliseEmail('not-an-email')).toBeNull();
    expect(normaliseEmail('   ')).toBeNull();
  });

  it('turns a phone into the digits of the E.164 number, no plus, spaces or leading zeros', () => {
    expect(normalisePhoneDigits('+971 50 123 4567')).toBe('971501234567');
    expect(normalisePhoneDigits('+971501234567')).toBe('971501234567');
    expect(normalisePhoneDigits('00971501234567')).toBe('971501234567');
    expect(normalisePhoneDigits('12')).toBeNull();
    expect(sha256Hex('971501234567')).toBe(
      'b7a8f5085aa733eb29857a02945bc84a5227e693708d469ec9fb21d34e9e44f5',
    );
  });

  it('hashes the same value to the same digest whatever the input spelling', () => {
    const a = buildUserData({
      email: '  A@B.com ',
      phoneE164: '+971 50 123 4567',
      leadId: null,
      fbclid: null,
      leadCreatedAt: new Date(0),
    });
    const b = buildUserData({
      email: 'a@b.com',
      phoneE164: '+971501234567',
      leadId: null,
      fbclid: null,
      leadCreatedAt: new Date(0),
    });
    expect(a).toEqual(b);
    expect(a?.em?.[0]).toBe(sha256Hex('a@b.com'));
    expect(a?.ph?.[0]).toBe(sha256Hex('971501234567'));
  });
});

describe('user data', () => {
  const base = {
    email: null,
    phoneE164: null,
    leadId: null,
    fbclid: null,
    leadCreatedAt: new Date(1_700_000_000_000),
  };

  it('is null when the lead has no identifier', () => {
    expect(buildUserData(base)).toBeNull();
    expect(buildUserData({ ...base, email: 'nope', phoneE164: '1', leadId: 'abc' })).toBeNull();
  });

  it('sends the Lead Ads id unhashed and fbc built from the fbclid', () => {
    const d = buildUserData({ ...base, leadId: '555000111222333', fbclid: 'IwAR-fake' });
    expect(d).toEqual({ lead_id: '555000111222333', fbc: 'fb.1.1700000000000.IwAR-fake' });
  });
});

describe('the event', () => {
  it('uses the change time (unix seconds), the row id and the documented CRM markers', () => {
    expect(event).toMatchObject({
      event_name: 'Lead',
      event_time: 1_793_527_200,
      event_id: '11111111-1111-4111-8111-111111111111',
      action_source: 'system_generated',
      custom_data: { event_source: 'crm', lead_event_source: 'SharkX CRM' },
    });
  });
});

describe('test_event_code', () => {
  it('is honoured on staging only', () => {
    const code = 'TEST12345';
    expect(capiTestCodeOf({ APP_ENV: 'staging', META_CAPI_TEST_EVENT_CODE: code })).toBe(code);
    expect(
      capiTestCodeOf({ APP_ENV: 'production', META_CAPI_TEST_EVENT_CODE: code }),
    ).toBeUndefined();
    expect(capiTestCodeOf({ APP_ENV: 'local', META_CAPI_TEST_EVENT_CODE: code })).toBeUndefined();
    expect(capiTestCodeOf({ APP_ENV: 'staging' })).toBeUndefined();
  });

  it('is in the body only when given', async () => {
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    await postEvent(cfg, { datasetId: '555000111', token: TOKEN, event });
    await postEvent(cfg, {
      datasetId: '555000111',
      token: TOKEN,
      event,
      testEventCode: 'TEST12345',
    });
    expect(meta.calls[0]?.body).not.toHaveProperty('test_event_code');
    expect(meta.calls[1]?.body).toMatchObject({ test_event_code: 'TEST12345' });
  });
});

describe('the request', () => {
  it('posts to the dataset with a bearer token, never in the URL, and a proof when the app secret is set', async () => {
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    await postEvent(
      { ...cfg, appSecret: 'fake-app-secret-123' },
      { datasetId: '555000111', token: TOKEN, event },
    );
    const call = meta.calls[0];
    expect(call?.url).toMatch(
      /^https:\/\/graph\.facebook\.com\/v27\.0\/555000111\/events\?appsecret_proof=[0-9a-f]{64}$/,
    );
    expect(call?.url).not.toContain(TOKEN);
    expect(call?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect((call?.body as { data: unknown[] } | undefined)?.data).toHaveLength(1);
  });
});

describe('classification', () => {
  const run = async (a: (typeof answers)[keyof typeof answers]) => {
    setGraphFetch(fakeMeta([a]).fetch);
    setGraphTimeout(50);
    try {
      await postEvent(cfg, { datasetId: '555000111', token: TOKEN, event });
      return null;
    } catch (e) {
      return e;
    }
  };

  it.each([
    ['badParameter', false, 'http_400_code_100'],
    ['badToken', false, 'http_401_code_190'],
    ['tooMany', true, 'http_429_code_4'],
    ['rateLimit400', true, 'http_400_code_17'],
    ['serverError', true, 'http_500'],
    ['timeout', true, 'network'],
  ] as const)('%s → retry=%s (%s)', async (name, retry, code) => {
    const err = await run(answers[name]);
    expect(err).toBeInstanceOf(GraphError);
    expect(classify(err)).toEqual({ retry, code });
  });

  it('an error never carries the token, the URL or the payload', async () => {
    const err = (await run(answers.badToken)) as Error;
    expect(JSON.stringify([err.message, err.name, { ...err }])).not.toContain(TOKEN);
    expect(JSON.stringify({ ...err })).not.toContain('graph.facebook.com');
  });
});
