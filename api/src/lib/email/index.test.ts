import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emailEnvSchema, parseEnv } from '../env.ts';
import { AppError } from '../errors/index.ts';
import {
  fileTransport,
  memoryTransport,
  pickTransport,
  resendTransport,
  sendEmail,
  setEmailTransport,
} from './index.ts';
import { renderTemplate } from './templates/index.ts';
import { withAssetBase } from './templates/layout.ts';

afterEach(() => {
  setEmailTransport(undefined);
  vi.unstubAllGlobals();
});

const LINK = 'http://localhost:3000/en/accept-invite/abc_DEF-123';
const samples = {
  invite: {
    name: 'Omar',
    inviterName: 'Alex',
    projectName: 'Acme Real Estate',
    link: LINK,
    expiresInHours: 72,
  },
  code: { code: '042517', expiresInMinutes: 10 },
  reset: { link: 'http://localhost:3000/en/reset/abc_DEF-123', expiresInMinutes: 60 },
  alert: {
    fingerprint: 'job:email.send:invite',
    message: 'job failed after 5 attempts',
    appEnv: 'staging',
  },
  connection_issue: {
    projectName: 'Acme Real Estate',
    state: 'needs_attention',
    reasonKey: 'inactivity',
    reconnectUrlPath: '/p/11111111-1111-4111-8111-111111111111/integrations',
  },
  project_access: {
    name: 'Omar',
    inviterName: 'Alex',
    projectName: 'Acme Real Estate',
    link: 'http://localhost:3000/login',
  },
  ticket_new: {
    projectName: 'Acme Real Estate',
    link: 'https://app.test/p/11111111-1111-4111-8111-111111111111/support',
  },
  ticket_resolved: {
    projectName: 'Acme Real Estate',
    link: 'https://app.test/p/11111111-1111-4111-8111-111111111111/support',
  },
  no_reply: {
    clientName: 'Acme Real Estate',
    link: 'https://app.test/en/p/11111111-1111-4111-8111-111111111111/leads',
  },
} as const;

describe('templates', () => {
  it.each(Object.keys(samples) as (keyof typeof samples)[])(
    '%s renders English with nothing undefined, in text and html',
    (name) => {
      const out = renderTemplate(name, 'en', samples[name]);
      for (const part of [out.subject, out.text, out.html]) {
        expect(part).not.toMatch(/undefined|\[object|null/);
        expect(part.length).toBeGreaterThan(10);
      }
      // YAN CRM look (R3 D11): the name, the footer endorsement, the Indigo header and button; nothing of SHARKX red
      expect(out.html).toContain('YAN CRM');
      expect(out.html).toContain('Powered by SHARKX');
      expect(out.html).toContain('#292b6f');
      expect(out.html).not.toMatch(/e70101|1c0f0f|Sharp Sans/i);
      expect(out.text).toContain('-- YAN CRM, powered by SHARKX');
      expect([out.subject, out.text, out.html].join(' ')).not.toMatch(/SharkX CRM|SHARKX CRM/);
    },
  );

  it('never uses a gradient, a web font or an exclamation mark, in any template', () => {
    for (const name of Object.keys(samples) as (keyof typeof samples)[]) {
      const out = renderTemplate(name, 'en', samples[name]);
      expect(out.html, name).not.toMatch(/gradient|@font-face|fonts.googleapis|<link|<style/i);
      expect(out.subject + out.text, name).not.toContain('!');
    }
  });

  it('shows the hosted lockup when the web address is known, and the name as text when it is not', () => {
    const none = renderTemplate('code', 'en', samples.code);
    expect(none.html).not.toContain('<img');
    expect(none.html).toContain('>YAN CRM</span>');
    const withLogo = withAssetBase('https://app.test/', () =>
      renderTemplate('code', 'en', samples.code),
    );
    expect(withLogo.html).toContain('src="https://app.test/brand/yan-logo-white@2x.png"');
    expect(withLogo.html).toContain('alt="YAN CRM"');
    // the base is only set around one render
    expect(renderTemplate('code', 'en', samples.code).html).not.toContain('<img');
  });

  it('puts a solid Indigo button with a white label on the invite', () => {
    const out = renderTemplate('invite', 'en', samples.invite);
    expect(out.html).toMatch(
      /<a href="[^"]+" style="[^"]*background:#292b6f;color:#fffeff;border-radius:14px/,
    );
  });

  it('a lead-source connection alert carries a reason code and no address', () => {
    const out = renderTemplate('connection_issue', 'en', {
      state: 'broken',
      platform: 'meta',
      reason: 'token_expired',
      reconnectUrlPath: '/p/11111111-1111-4111-8111-111111111111/integrations',
    });
    expect(out.text).toContain('token_expired');
    expect(out.text).toContain('meta');
    expect(out.text).not.toMatch(/@/);
    expect(out.html).not.toMatch(/@/);
  });

  it('the code and the links are in both the text and the html part', () => {
    const code = renderTemplate('code', 'en', samples.code);
    expect(code.text).toContain('042517');
    expect(code.html).toContain('042517');
    const invite = renderTemplate('invite', 'en', samples.invite);
    expect(invite.text).toContain(LINK);
    expect(invite.html).toContain(LINK);
    expect(invite.text).toContain('Acme Real Estate');
  });

  it('an invite without an inviter or a project still reads well', () => {
    const out = renderTemplate('invite', 'en', {
      ...samples.invite,
      inviterName: null,
      projectName: null,
    });
    expect(out.text).toContain('Your SHARKX team invited you to YAN CRM.');
  });

  it('escapes html in names', () => {
    const out = renderTemplate('invite', 'en', {
      ...samples.invite,
      name: '<script>alert(1)</script>',
    });
    expect(out.html).not.toContain('<script>');
    expect(out.html).toContain('&lt;script&gt;');
  });

  it('refuses data that does not match the template', () => {
    expect(() => renderTemplate('code', 'en', { code: '12' })).toThrow();
    expect(() => renderTemplate('invite', 'en', { name: 'x' })).toThrow();
  });

  it('no_reply carries the client name and the link, and drops a phone or a message', () => {
    const out = renderTemplate('no_reply', 'en', {
      clientName: 'Acme <Real>',
      link: 'https://app.test/en/p/x/leads',
      phone: '+971504127781',
      body: 'secret message',
    });
    expect(out.text).toContain('Acme <Real>');
    expect(out.text).toContain('https://app.test/en/p/x/leads');
    expect(out.html).toContain('Acme &lt;Real&gt;');
    expect(out.html).not.toContain('<Real>');
    expect(out.text).not.toContain('+971504127781');
    expect(out.html).not.toContain('+971504127781');
    expect(out.text).not.toContain('secret message');
    expect(out.html).not.toContain('secret message');
    expect(() => renderTemplate('no_reply', 'en', { clientName: 'Acme' })).toThrow();
  });

  it('other locales render English until the D18 batch', () => {
    expect(renderTemplate('code', 'ar', samples.code).subject).toBe(
      renderTemplate('code', 'en', samples.code).subject,
    );
  });

  it('no email carries a password', () => {
    for (const [name, data] of Object.entries(samples)) {
      const out = renderTemplate(name as keyof typeof samples, 'en', data);
      expect(out.text.toLowerCase()).not.toMatch(/your password is/);
    }
  });
});

describe('sendEmail', () => {
  it('hands the rendered message to the transport', async () => {
    const mem = memoryTransport();
    setEmailTransport(mem);
    await sendEmail({ to: 'omar@example.com', template: 'code', locale: 'en', data: samples.code });
    expect(mem.sent).toHaveLength(1);
    expect(mem.sent[0]).toMatchObject({ to: 'omar@example.com', template: 'code' });
    expect(mem.sent[0]?.text).toContain('042517');
    expect(mem.sent[0]?.from).toMatch(/sharkx/i);
  });

  it('a transport failure is INTEGRATION_ERROR', async () => {
    setEmailTransport({
      send: async () => {
        throw new Error('smtp down for omar@example.com');
      },
    });
    const err = await sendEmail({
      to: 'omar@example.com',
      template: 'code',
      locale: 'en',
      data: samples.code,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('INTEGRATION_ERROR');
    expect((err as AppError).message).not.toContain('omar');
  });
});

describe('transports', () => {
  it('file transport writes one json file per message, in local only', async () => {
    const dir = `${await mkdtemp(join(tmpdir(), 'mail-'))}/`;
    const msg = {
      from: 'a',
      to: 'b@example.com',
      subject: 's',
      text: 'code 123456',
      html: '<p/>',
      template: 'code',
    };
    await fileTransport('local', dir).send(msg);
    const files = await readdir(dir);
    expect(files).toHaveLength(1);
    expect(JSON.parse(await readFile(join(dir, files[0] as string), 'utf8'))).toMatchObject({
      to: 'b@example.com',
      text: 'code 123456',
    });
    await expect(fileTransport('staging', dir).send(msg)).rejects.toThrow(/local/);
    await expect(fileTransport('production', dir).send(msg)).rejects.toThrow(/local/);
    expect(await readdir(dir)).toHaveLength(1);
  });

  it('resend transport posts JSON with the key and reports the status only', async () => {
    const fetchMock = vi.fn(
      async () => new Response('{"error":"bad address omar@example.com"}', { status: 422 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const t = resendTransport('re_key');
    const msg = {
      from: 'SharkX <a@b.co>',
      to: 'omar@example.com',
      subject: 's',
      text: 't',
      html: 'h',
    };
    const err = await t.send(msg).catch((e: unknown) => e);
    expect((err as Error).message).toBe('resend responded 422');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer re_key');
    expect(JSON.parse(init.body as string)).toEqual({
      from: msg.from,
      to: ['omar@example.com'],
      subject: 's',
      text: 't',
      html: 'h',
    });
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }));
    await expect(t.send(msg)).resolves.toBeUndefined();
  });

  it('picks resend with a key, files locally without one, and refuses anything else', () => {
    expect(pickTransport({ APP_ENV: 'staging', RESEND_API_KEY: 'k' })).toHaveProperty('send');
    expect(pickTransport({ APP_ENV: 'local' })).toHaveProperty('send');
    expect(() => pickTransport({ APP_ENV: 'production' })).toThrow(/RESEND_API_KEY/);
  });
});

describe('email env', () => {
  it('requires the key, sender and alert inbox outside local', () => {
    expect(() => parseEnv(emailEnvSchema, { APP_ENV: 'staging' }, 'email')).toThrow(
      /RESEND_API_KEY[\s\S]*EMAIL_FROM[\s\S]*ALERT_EMAIL/,
    );
    expect(parseEnv(emailEnvSchema, { APP_ENV: 'local' }, 'email').APP_ENV).toBe('local');
  });
});
