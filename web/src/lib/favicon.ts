// R5: the same-origin address of a client's stored icon, or undefined when none exists. `?v=` is the time the icon was
// stored, so a replaced icon is never served from the browser's cache.
export function faviconSrc(o: {
  id: string;
  hasFavicon: boolean;
  faviconAt: string | null;
}): string | undefined {
  if (!o.hasFavicon) return undefined;
  const v = o.faviconAt ? `?v=${encodeURIComponent(o.faviconAt)}` : '';
  return `/api/projects/${o.id}/favicon${v}`;
}
