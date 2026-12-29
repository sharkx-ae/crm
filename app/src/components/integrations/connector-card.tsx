import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { HealthState } from '../../contracts/common.ts';
import { layout } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { SourceMark } from '../leads/source-mark.tsx';
import { Card } from '../ui/card.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';
import { HealthPill } from './health-pill.tsx';

/**
 * One connector (M16 S1, the mockup's card): its mark, its name, one line under it, a chevron when it opens, and its
 * health as an icon and a word. A connector that cannot be used yet is quieter and is not a button.
 */
export function ConnectorCard({
  platform,
  name,
  namePicture,
  line,
  status,
  onPress,
  muted = false,
  hint,
  extra,
}: {
  platform: string;
  name: string;
  /** The client project's picture before its name (Connections, M24 S7). */
  namePicture?: ReactNode;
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
      <View style={styles.row}>
        <SourceMark source={platform} size={40} />
        <View style={styles.text}>
          <View style={styles.name}>
            {namePicture}
            <Text variant="bodyStrong" style={styles.nameText}>
              {name}
            </Text>
          </View>
          {line ? <Text tone="muted">{line}</Text> : null}
        </View>
        {onPress ? <Icon name="forward" size={20} color={colors.inkMuted} /> : null}
      </View>
      <HealthPill status={status} />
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
  text: { flex: 1, gap: layout.line },
  name: { flexDirection: 'row', alignItems: 'center', gap: layout.icon },
  nameText: { flexShrink: 1 },
});
