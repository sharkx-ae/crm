import { View } from 'react-native';
import { initials, personColor } from '../../lib/design/avatar.ts';
import { MIN_TARGET } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { Text } from './text.tsx';

/** Initials in a circle. Decorative: the name or the email stands next to it. */
export function Initials({ name, seed, size }: { name: string; seed: string; size: number }) {
  const look = personColor(seed, useTheme().colors);
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: look.fill,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text
        variant="bodyStrong"
        allowFontScaling={false}
        style={[{ color: look.ink }, size < MIN_TARGET - 8 && { fontSize: 11, lineHeight: 14 }]}
      >
        {initials(name)}
      </Text>
    </View>
  );
}
