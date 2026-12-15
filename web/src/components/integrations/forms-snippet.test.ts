import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, requestInterceptor, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../../public/forms.js'),
  'utf8',
);
const KEY = 'contact-form-key-0123456789abcdef';
const PAGE = 'http://clinic.test/contact?utm_source=ad&utm_medium=cpc&gclid=g1&fbclid=f1';
const SCRIPT = `<script src="http://crm.test/forms.js" data-key="${KEY}" async></script>`;

type Post = { url: string; body: string };

function resources() {
  return {
    interceptors: [
      requestInterceptor((request) => {
        if (request.url.endsWith('/forms.js')) {
          return new Response(source, { headers: { 'content-type': 'text/javascript' } });
        }
        return undefined;
      }),
    ],
  };
}

async function openPage(html: string): Promise<{ dom: JSDOM; posts: Post[] }> {
  const posts: Post[] = [];
  const virtualConsole = new VirtualConsole();
  const errors: string[] = [];
  virtualConsole.on('jsdomError', (error: unknown) => {
    errors.push(error instanceof Error ? error.message : String(error));
  });
  const dom = new JSDOM(html, {
    url: PAGE,
    runScripts: 'dangerously',
    resources: resources(),
    virtualConsole,
    beforeParse(window) {
      window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        posts.push({ url: String(input), body: String(init?.body ?? '') });
        return new window.Response(null, { status: 204 });
      }) as typeof fetch;
      Object.defineProperty(window.navigator, 'sendBeacon', {
        configurable: true,
        value: undefined,
      });
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(errors, errors.join('\n')).toEqual([]);
  return { dom, posts };
}

async function submit(form: HTMLFormElement): Promise<boolean> {
  let pageHandler = false;
  form.addEventListener('submit', (event) => {
    pageHandler = true;
    expect(event.defaultPrevented).toBe(false);
    event.preventDefault();
  });
  form.requestSubmit();
  await new Promise((resolve) => setTimeout(resolve, 20));
  return pageHandler;
}

function expectLeadPost(posts: Post[]): void {
  expect(posts).toHaveLength(1);
  const post = posts[0];
  if (!post) throw new Error('missing post');
  expect(post.url).toBe(`http://crm.test/api/forms/${encodeURIComponent(KEY)}`);
  expect(JSON.parse(post.body)).toMatchObject({
    email: 'ada@clinic.test',
    name: 'Ada',
    company_website: 'https://ada.example',
    utm_source: 'ad',
    utm_medium: 'cpc',
    gclid: 'g1',
    fbclid: 'f1',
  });
}

const FORM = `<form id="contact" action="/thanks">
  <input name="name" value="Ada">
  <input name="email" value="ada@clinic.test">
  <input name="company_website" value="https://ada.example">
  <button type="submit">Send</button>
</form>`;

describe('website snippet', () => {
  it('posts a form whose id is contact when the script sits after the form', async () => {
    const { dom, posts } = await openPage(
      `<!doctype html><html><body>${FORM}${SCRIPT}</body></html>`,
    );
    const form = dom.window.document.querySelector('#contact');
    if (!(form instanceof dom.window.HTMLFormElement)) throw new Error('missing form');
    expect(await submit(form)).toBe(true);
    expectLeadPost(posts);
  });

  it('posts a form whose id is contact when the async script is in the head', async () => {
    const { dom, posts } = await openPage(
      `<!doctype html><html><head>${SCRIPT}</head><body>${FORM}</body></html>`,
    );
    const form = dom.window.document.querySelector('#contact');
    if (!(form instanceof dom.window.HTMLFormElement)) throw new Error('missing form');
    expect(await submit(form)).toBe(true);
    expectLeadPost(posts);
  });

  it('posts a form that appears after the script has already run', async () => {
    const { dom, posts } = await openPage(
      `<!doctype html><html><head>${SCRIPT}</head><body></body></html>`,
    );
    const form = dom.window.document.createElement('form');
    form.id = 'contact';
    form.action = '/thanks';
    const name = dom.window.document.createElement('input');
    name.name = 'name';
    name.value = 'Ada';
    const email = dom.window.document.createElement('input');
    email.name = 'email';
    email.value = 'ada@clinic.test';
    const site = dom.window.document.createElement('input');
    site.name = 'company_website';
    site.value = 'https://ada.example';
    form.append(name, email, site);
    dom.window.document.body.append(form);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await submit(form)).toBe(true);
    expectLeadPost(posts);
  });

  it('still sends the tracking values when the visitor moved to a page without them', async () => {
    const { dom, posts } = await openPage(
      `<!doctype html><html><body>${FORM}${SCRIPT}</body></html>`,
    );
    // The landing page carried ?gclid=...; the form is on the next page, whose URL has no query.
    (dom.window as unknown as { eval(code: string): void }).eval(
      "history.replaceState({}, '', '/contact-us/')",
    );
    const form = dom.window.document.querySelector('#contact');
    if (!(form instanceof dom.window.HTMLFormElement)) throw new Error('missing form');
    expect(await submit(form)).toBe(true);
    expectLeadPost(posts);
  });

  it('prefers the values in the current URL over the kept ones', async () => {
    const { dom, posts } = await openPage(
      `<!doctype html><html><body>${FORM}${SCRIPT}</body></html>`,
    );
    (dom.window as unknown as { eval(code: string): void }).eval(
      "history.replaceState({}, '', '/contact-us/?gclid=fresh')",
    );
    const form = dom.window.document.querySelector('#contact');
    if (!(form instanceof dom.window.HTMLFormElement)) throw new Error('missing form');
    await submit(form);
    expect(JSON.parse(posts[0]?.body ?? '{}')).toMatchObject({ gclid: 'fresh', utm_source: 'ad' });
  });

  it('keeps the answers when the page clears the form in its own submit handler first', async () => {
    // A page handler registered before the snippet reads the fields, then calls form.reset(). The snippet must read the
    // answers before that handler runs, or the lead arrives with every field empty.
    const form = `<form id="contact">
      <input name="name"><input name="phone"><input name="email">
      <textarea name="message"></textarea><button type="submit">Send</button>
    </form>
    <script>
      document.getElementById('contact').addEventListener('submit', function (e) {
        e.preventDefault();
        e.target.reset();
      });
    </script>`;
    const { dom, posts } = await openPage(
      `<!doctype html><html><body>${form}${SCRIPT}</body></html>`,
    );
    const el = dom.window.document.querySelector('#contact');
    if (!(el instanceof dom.window.HTMLFormElement)) throw new Error('missing form');
    const set = (name: string, value: string) => {
      const field = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`);
      if (!field) throw new Error(`missing ${name}`);
      field.value = value;
    };
    set('name', 'Ada Lovelace');
    set('phone', '+971501234567');
    set('email', 'ada@clinic.test');
    set('message', 'Hello');
    el.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0]?.body ?? '{}')).toMatchObject({
      name: 'Ada Lovelace',
      phone: '+971501234567',
      email: 'ada@clinic.test',
      message: 'Hello',
    });
    // The page really did clear the form afterwards.
    expect((el.elements.namedItem('name') as HTMLInputElement).value).toBe('');
  });

  it('sends a filled snippet honeypot and keeps the page company_website field', async () => {
    const { dom, posts } = await openPage(
      `<!doctype html><html><body>${FORM}${SCRIPT}</body></html>`,
    );
    const form = dom.window.document.querySelector('#contact');
    if (!(form instanceof dom.window.HTMLFormElement)) throw new Error('missing form');
    const hp = form.querySelector('[data-sharkx-hp="1"]');
    if (!(hp instanceof dom.window.HTMLInputElement)) throw new Error('missing honeypot');
    expect(hp.name).toBe('sharkx_hp');
    hp.value = 'bot';
    expect(await submit(form)).toBe(true);
    const post = posts[0];
    if (!post) throw new Error('missing post');
    expect(JSON.parse(post.body)).toMatchObject({
      company_website: 'https://ada.example',
      sharkx_hp: 'bot',
    });
  });
});
