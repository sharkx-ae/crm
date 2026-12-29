import type { ViewStyle } from 'react-native';
import { CONTENT_MAX_WIDTH, FORM_MAX_WIDTH } from '../../lib/layout/size-class.ts';

// M9 option A: content never stretches. On a phone these change nothing (width 100% is the screen); from 600 pt the
// column stops at its maximum and is centred. Use them on the container of a screen's content, not on each child.
export const contentColumn: ViewStyle = {
  width: '100%',
  maxWidth: CONTENT_MAX_WIDTH,
  alignSelf: 'center',
};

export const formColumn: ViewStyle = {
  width: '100%',
  maxWidth: FORM_MAX_WIDTH,
  alignSelf: 'center',
};
