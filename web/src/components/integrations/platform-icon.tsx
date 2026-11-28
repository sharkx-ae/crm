import type { SVGProps } from 'react';
import type { HubPlatform } from '../../contracts/hub.ts';

const PATH: Record<HubPlatform, string> = {
  whatsapp: 'M5 19l1.2-3.2A7 7 0 1 1 12 19H5z',
  meta: 'M4 16c2-6 4-6 6 0M10 16c2-8 4-8 6 0',
  google: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 0v8h8',
  tiktok: 'M14 6c1 2 3 3 5 3v3c-2 0-4-.6-5-1.6V16a5 5 0 1 1-5-5',
  linkedin: 'M6 10v8M6 6.5h.1M10 18v-5a2.5 2.5 0 0 1 5 0v5',
  snapchat:
    'M12 4c2 0 3 2 3 4 1 0 2 .4 2 1.5S16 12 15 12c0 2 1 3 2 4-2 .6-3 1-5 1s-3-.4-5-1c1-1 2-2 2-4-1 0-2-.4-2-1.5S8 8 9 8c0-2 1-4 3-4z',
  website: 'M4 6h16v12H4zM4 10h16',
  csv: 'M6 3h8l4 4v14H6zM14 3v4h4',
};

export function PlatformIcon({
  platform,
  ...rest
}: { platform: HubPlatform } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      {...rest}
    >
      <path d={PATH[platform]} />
    </svg>
  );
}
