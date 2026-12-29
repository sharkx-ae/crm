import { Pressable, StyleSheet, Switch, View } from 'react-native';
import type { LeadStatus } from '../../contracts/common.ts';
import type { Draft } from '../../lib/conversion/mapping.ts';
import { t } from '../../lib/i18n/index.ts';
import { layout, MIN_TARGET } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { StatusLabel } from '../leads/status-label.tsx';
import { Card } from '../ui/card.tsx';
import { TextField } from '../ui/text-field.tsx';

// One lead status: the Send switch, the Meta event and the Google conversion action (M17 S3).
export function MappingCard({
  status,
  draft,
  problem,
  disabled,
  onChange,
}: {
  status: LeadStatus;
  draft: Draft;
  problem?: { meta?: true; google?: true } | undefined;
  disabled: boolean;
  onChange: (patch: Partial<Draft>) => void;
}) {
  const { colors } = useTheme();
  const name = t(`conversion.status.${status}`);
  return (
    <Card>
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={t('conversion.mapping.sendLabel', { status: name })}
        accessibilityState={{ checked: draft.enabled, disabled }}
        disabled={disabled}
        onPress={() => onChange({ enabled: !draft.enabled })}
        style={styles.row}
      >
        {/* A box of its own: the pill aligns itself to the top, the box sits level with the switch. */}
        <View>
          <StatusLabel status={status} />
        </View>
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Switch
            value={draft.enabled}
            disabled={disabled}
            trackColor={{ false: colors.switchOff, true: colors.accent }}
            thumbColor={colors.switchThumb}
          />
        </View>
      </Pressable>
      <TextField
        label={t('conversion.mapping.sendToMeta')}
        accessibilityLabel={t('conversion.mapping.metaLabel', { status: name })}
        value={draft.metaEvent}
        placeholder={t('conversion.mapping.metaOff')}
        maxLength={50}
        autoCorrect={false}
        editable={!disabled}
        error={problem?.meta ? t('conversion.mapping.metaInvalid') : null}
        onChangeText={(metaEvent) => onChange({ metaEvent })}
      />
      <TextField
        label={t('conversion.mapping.google')}
        accessibilityLabel={t('conversion.mapping.googleLabel', { status: name })}
        value={draft.googleEvent}
        placeholder={t('conversion.mapping.googleOff')}
        maxLength={20}
        keyboardType="number-pad"
        editable={!disabled}
        error={problem?.google ? t('conversion.mapping.googleInvalid') : null}
        onChangeText={(googleEvent) => onChange({ googleEvent })}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: MIN_TARGET,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: layout.group,
  },
});
