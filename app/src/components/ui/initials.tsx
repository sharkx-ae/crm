import { View } from 'react-native';
import { initials, personColor } from '../../lib/design/avatar.ts';
import { MIN_TARGET } from '../../theme/theme.ts';
import { Text } from './text.tsx';

/** Initials in a circle. Decorative: the name or the email stands next to it. */
export function Initials({ name, seed, size }: { name: string; seed: string; size: number }) {
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: personColor(seed),
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text
        variant="bodyStrong"
        tone="onAccent"
        allowFontScaling={false}
        style={size < MIN_TARGET - 8 ? { fontSize: 11, lineHeight: 14 } : undefined}
      >
        {initials(name)}
      </Text>
    </View>
  );
}
