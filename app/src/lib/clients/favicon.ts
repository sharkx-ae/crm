import type { ProjectFaviconResponse, ProjectOption } from '../../contracts/projects.ts';
import { pngFromIco } from './ico.ts';
import { safeSvg } from './svg.ts';

// The client project's icon (M19 S1, M24 S7). In memory only, emptied at sign-out. It comes from the client's own
// website, so it is not ours: of an ICO only a PNG inside it is drawn, an SVG only after svg.ts has checked it and
// written it anew. Whatever cannot be drawn gives null, and the initials are shown.

export type ProjectPicture = { kind: 'image'; uri: string } | { kind: 'svg'; xml: string };

const SVG_MAX = 100 * 1024;

function svgText(binary: string): string | null {
  if (binary.length > SVG_MAX || binary.includes('\0')) return null;
  // UTF-8 to text without TextDecoder; it throws on bytes that are not UTF-8.
  return decodeURIComponent(
    binary.replace(/[\s\S]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`),
  );
}

export function pictureOf(f: ProjectFaviconResponse): ProjectPicture | null {
  try {
    if (f.mediaType === 'image/x-icon') {
      const png = pngFromIco(Uint8Array.from(atob(f.bytes), (c) => c.charCodeAt(0)));
      if (!png) return null;
      let binary = '';
      for (const byte of png) binary += String.fromCharCode(byte);
      return { kind: 'image', uri: `data:image/png;base64,${btoa(binary)}` };
    }
    if (f.mediaType === 'image/svg+xml') {
      const text = svgText(atob(f.bytes));
      const xml = text === null ? null : safeSvg(text);
      return xml === null ? null : { kind: 'svg', xml };
    }
    return { kind: 'image', uri: `data:${f.mediaType};base64,${f.bytes}` };
  } catch {
    return null; // not base64, not UTF-8
  }
}

type Owner = Pick<ProjectOption, 'id' | 'hasFavicon' | 'faviconAt'>;
const icons = new Map<string, Promise<ProjectPicture | null>>();

export const faviconCache = {
  /** Asked once per version of the icon; a failure shows the initials and is asked again next time. */
  get(
    p: Owner,
    load: (id: string) => Promise<ProjectFaviconResponse>,
  ): Promise<ProjectPicture | null> {
    if (!p.hasFavicon) return Promise.resolve(null);
    const key = `${p.id}|${p.faviconAt}`;
    const known = icons.get(key);
    if (known) return known;
    const next = load(p.id).then(pictureOf, () => {
      icons.delete(key);
      return null;
    });
    icons.set(key, next);
    return next;
  },
  clear: () => icons.clear(),
};
