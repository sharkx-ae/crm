import { useWindowDimensions } from 'react-native';
import { LARGE_TEXT } from '../../theme/theme.ts';

/** True when the system text is large enough that side by side no longer fits (M24 S2). */
export function useLargeText(): boolean {
  return useWindowDimensions().fontScale > LARGE_TEXT;
}
