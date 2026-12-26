import { StyleSheet, View } from 'react-native';
import { sourceLabel } from '../../lib/leads/source.ts';
import { space } from '../../theme/theme.ts';
import { Text } from '../ui/text.tsx';
import { SourceMark } from './source-mark.tsx';

export { sourceLabel, sourceName } from '../../lib/leads/source.ts';

// The platform the lead came from: its mark (22) and its name beside it (M10 S4). Platform names are not translated.
export function SourceTag({
  source,
  answers,
  compact = false,
}: {
  source: string;
  /** The lead's form answers: a website lead from another channel shows that channel's name. */
  answers?: Record<string, string>;
  /** One line: the sub label (the channel behind a website lead) is left out of what is drawn; the spoken label keeps it. */
  compact?: boolean;
}) {
  const { name, sub } = sourceLabel(source, answers);
  return (
    <View accessible accessibilityLabel={sub ? `${name}. ${sub}` : name} style={styles.row}>
      <SourceMark source={source} />
      <View style={styles.text}>
        <Text numberOfLines={1}>{name}</Text>
        {sub && !compact ? (
          <Text variant="label" tone="muted" numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexShrink: 1 },
  text: { flexShrink: 1 },
});
