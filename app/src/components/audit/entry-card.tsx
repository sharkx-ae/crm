import { StyleSheet, View } from 'react-native';
import type { PhoneAuditEntry } from '../../contracts/audit.ts';
import { actionIcon, actionText, whoLine } from '../../lib/audit/present.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { layout } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { Card } from '../ui/card.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

/** One audit entry: what happened, who and for which client project, and the time. Read only. */
export function EntryCard({ entry, time }: { entry: PhoneAuditEntry; time: string }) {
  const { colors } = useTheme();
  const large = useLargeText();
  const what = actionText(entry.action);
  const who = whoLine(entry);
  return (
    <Card>
      <View accessible accessibilityLabel={`${what}. ${who}. ${time}`} style={styles.row}>
        <Icon name={actionIcon(entry.action)} size={22} color={colors.accent} />
        <View style={styles.text}>
          <Text variant="bodyStrong">{what}</Text>
          <Text tone="muted">{who}</Text>
          {large ? <Text tone="muted">{time}</Text> : null}
        </View>
        {large ? null : <Text tone="muted">{time}</Text>}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  // The time is top end, on the line of what happened (M24 S2).
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: layout.icon },
  text: { flex: 1, gap: layout.line },
});
