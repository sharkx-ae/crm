'use client';

import { useTheme } from '../shell/theme-provider.tsx';
import { YanLogo } from './yan-logo.tsx';

type Props = Omit<Parameters<typeof YanLogo>[0], 'tone'>;

/**
 * The logo on the page ground of the current theme: white on the dark ground (guide version B), Yan Indigo on the light
 * one (version C). Never on the Indigo cover, which always takes the white lockup: use <YanLogo tone="white"> there.
 */
export function ThemedLogo(props: Props) {
  const { theme } = useTheme();
  return <YanLogo {...props} tone={theme === 'dark' ? 'white' : 'indigo'} />;
}
