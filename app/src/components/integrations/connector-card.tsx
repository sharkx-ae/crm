import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { HealthState } from '../../contracts/common.ts';
import { layout } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { Card } from '../ui/card.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';
import { ConnectorHead } from './connector-head.tsx';

/**
 * One connector (M16 S1, the mockup's card): its mark, its name with its health (an icon and a word) at the end of the
 * line, one line under them and a chevron when it opens. A connector that cannot be used yet is quieter and is not a
 * button.
 */
export function ConnectorCard({
  platform,
  name,
  projectPicture,
  line,
  status,
  onPress,
  muted = false,
  hint,
  extra,
}: {
  platform: string;
  name: string;
  /** The client project's picture, under the platform's mark (Connections, M24 S7). */
  projectPicture?: ReactNode;
  line: string | null;
  status: HealthState;
  onPress?: () => void;
  muted?: boolean;
  hint?: string;
  extra?: ReactNode;
}) {
  const { colors } = useTheme();
  const body = (
    <Card style={muted ? styles.cardMuted : undefined}>
      <ConnectorHead
        platform={platform}
        markSize={40}
        belowMark={projectPicture}
        name={name}
        status={status}
      >
        {line || onPress ? (
          <View style={styles.row}>
            <Text tone="muted" style={styles.text}>
              {line}
            </Text>
            {onPress ? <Icon name="forward" size={20} color={colors.inkMuted} /> : null}
          </View>
        ) : null}
      </ConnectorHead>
      {extra}
    </Card>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityHint={hint} onPress={onPress}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

const styles = StyleSheet.create({
  cardMuted: { opacity: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: layout.picture },
  text: { flex: 1 },
});
