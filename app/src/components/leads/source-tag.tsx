import { StyleSheet, View } from 'react-native';
import { colors, space } from '../../theme/theme.ts';
import { Text } from '../ui/text.tsx';

// The platform the lead came from, in mono caps. Platform names are not translated (they are the platforms' own).
export function SourceTag({ source }: { source: string }) {
  return (
    <View style={styles.tag}>
      <Text variant="label" tone="ink" numberOfLines={1}>
        {source}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 8,
    paddingHorizontal: space[2],
    paddingVertical: 2,
    flexShrink: 0,
  },
});
