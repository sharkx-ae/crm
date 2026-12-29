import { StyleSheet, View } from 'react-native';
import type { Stage } from '../../contracts/pipeline.ts';
import { t } from '../../lib/i18n/index.ts';
import { leadCountText } from '../../lib/stages/stages.ts';
import { layout, radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { IconButton } from '../ui/icon-button.tsx';
import { Text } from '../ui/text.tsx';

/** One stage: its place, name, number of leads and the menu. */
export function StageRow({
  stage,
  number,
  disabled,
  onMenu,
}: {
  stage: Stage;
  number: number;
  disabled: boolean;
  onMenu: (id: string) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <View
        accessible
        accessibilityLabel={`${number}. ${stage.name}. ${leadCountText(stage.leadCount)}`}
        style={styles.what}
      >
        <Text tone="muted" style={styles.number}>
          {number}
        </Text>
        <View style={styles.text}>
          <Text variant="bodyStrong">{stage.name}</Text>
          <Text tone="muted">{leadCountText(stage.leadCount)}</Text>
        </View>
      </View>
      <IconButton
        icon="dots"
        framed
        label={t('stages.menu', { name: stage.name })}
        disabled={disabled}
        onPress={() => onMenu(stage.id)}
      />
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: {
      minHeight: 64,
      flexDirection: 'row',
      alignItems: 'center',
      gap: layout.icon,
      paddingStart: layout.card,
      paddingEnd: layout.card,
      paddingVertical: space[2],
      backgroundColor: colors.panel,
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.line,
    },
    what: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: layout.group },
    number: { minWidth: 20, fontVariant: ['tabular-nums'] },
    text: { flex: 1, gap: layout.line },
  }),
);
