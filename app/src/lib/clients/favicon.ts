import type { ProjectFaviconResponse, ProjectOption } from '../../contracts/projects.ts';

// The client project's icon (M19 S1). In memory only. SVG and ICO keep the initials: phones do not draw them reliably,
// and an SVG from a client's site is not ours.
const DRAWN = new Set<string>(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

export const iconUri = (f: ProjectFaviconResponse): string | null =>
  DRAWN.has(f.mediaType) ? `data:${f.mediaType};base64,${f.bytes}` : null;

type Owner = Pick<ProjectOption, 'id' | 'hasFavicon' | 'faviconAt'>;
const icons = new Map<string, Promise<string | null>>();

export const faviconCache = {
  /** Asked once per version of the icon; a failure shows the initials and is asked again next time. */
  get(p: Owner, load: (id: string) => Promise<ProjectFaviconResponse>): Promise<string | null> {
    if (!p.hasFavicon) return Promise.resolve(null);
    const key = `${p.id}|${p.faviconAt}`;
    const known = icons.get(key);
    if (known) return known;
    const next = load(p.id).then(iconUri, () => {
      icons.delete(key);
      return null;
    });
    icons.set(key, next);
    return next;
  },
  clear: () => icons.clear(),
};
