// Shared frame for every email. YAN CRM look (R3 P6, decision D11): a solid Yan Indigo header with the white lockup, a
// white card on a Mist page, a solid Indigo button with a white label (12.5 : 1; email clients drop gradients and web
// fonts), a system font stack, and a "Powered by SHARKX" footer. No gradient, no web font, no emoji. Email clients ignore
// external CSS, so everything is inline. Colours are the palette of skills/yan-crm-brand-guidelines/assets/tokens.json.
const INDIGO = '#292b6f';
const WHITE = '#fffeff';
const MIST = '#e6e5ff';
const MUTED = '#5a5b8e'; // light-theme inkMuted: 5.6 : 1 on white
const FONT = "'Segoe UI',Helvetica,Arial,sans-serif";
const NAME = 'YAN CRM';

export const escapeHtml = (s: string): string =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

export type Rendered = { subject: string; text: string; html: string };

type Block = {
  paragraphs: string[];
  button?: { label: string; url: string };
  code?: string;
  note?: string;
};

// Where the hosted lockup lives (the web app's /brand folder). Set around one render by `withAssetBase`; without it the
// header shows the name as text, which is also what a client that blocks remote images shows (the image's alt text).
let assetBase: string | undefined;
export function withAssetBase<T>(base: string | undefined, run: () => T): T {
  const before = assetBase;
  assetBase = base?.replace(/\/+$/, '');
  try {
    return run();
  } finally {
    assetBase = before;
  }
}

// 160 px wide at 2x (the PNG is 320 px): above the 96 px minimum, with the 2X clear space (about 19 px) inside the 24 px padding.
const LOGO_W = 160;
const LOGO_H = 74;

const header = (): string => {
  const text = `font-family:${FONT};font-size:22px;font-weight:700;letter-spacing:2px;color:${WHITE};line-height:${LOGO_H}px`;
  return assetBase
    ? `<img src="${escapeHtml(assetBase)}/brand/yan-logo-white@2x.png" width="${LOGO_W}" height="${LOGO_H}" alt="${NAME}" style="display:block;border:0;${text}">`
    : `<span style="${text}">${NAME}</span>`;
};

/** Builds the text and HTML parts from the same blocks, so they can never disagree. */
export function frame(subject: string, heading: string, block: Block): Rendered {
  const text = [
    heading,
    '',
    ...block.paragraphs,
    ...(block.code ? ['', block.code] : []),
    ...(block.button ? ['', `${block.button.label}: ${block.button.url}`] : []),
    ...(block.note ? ['', block.note] : []),
    '',
    `-- ${NAME}, powered by SHARKX`,
  ].join('\n');

  const p = (s: string) =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:${INDIGO}">${escapeHtml(s)}</p>`;
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:${MIST};font-family:${FONT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:${WHITE};border-radius:20px">
<tr><td style="padding:24px 32px;background:${INDIGO};border-radius:20px 20px 0 0">${header()}</td></tr>
<tr><td style="padding:32px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.2;color:${INDIGO}">${escapeHtml(heading)}</h1>
${block.paragraphs.map(p).join('\n')}
${block.code ? `<p style="margin:0 0 24px;font-size:32px;font-weight:700;letter-spacing:8px;color:${INDIGO}">${escapeHtml(block.code)}</p>` : ''}
${block.button ? `<p style="margin:0 0 24px"><a href="${escapeHtml(block.button.url)}" style="display:inline-block;padding:14px 24px;background:${INDIGO};color:${WHITE};border-radius:14px;font-weight:700;text-decoration:none">${escapeHtml(block.button.label)}</a></p>` : ''}
${block.note ? `<p style="margin:0;font-size:13px;line-height:1.5;color:${MUTED}">${escapeHtml(block.note)}</p>` : ''}
</td></tr></table>
<p style="margin:16px 0 0;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${MUTED}">Powered by SHARKX</p>
</td></tr></table>
</body></html>`;
  return { subject, text, html };
}
