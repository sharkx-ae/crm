import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { Icon } from '../ui/icon.tsx';
import { OptionRow } from '../ui/option-row.tsx';
import { Text } from '../ui/text.tsx';

export type Choice = { value: string; label: string };

/** A dropdown of the web as a field that opens its choices in place, inside the sheet. */
export function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly Choice[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const shown = options.find((o) => o.value === value)?.label ?? '';
  return (
    <View style={styles.wrap}>
      <Text variant="label" tone="muted">
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={styles.field}
      >
        <Text style={styles.value}>{shown}</Text>
        <Icon name={open ? 'up' : 'down'} size={20} />
      </Pressable>
      {open
        ? options.map((o) => (
            <OptionRow
              key={o.value}
              title={o.label}
              selected={o.value === value}
              onPress={() => {
                onChange(o.value);
                setOpen(false);
              }}
            />
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[2] },
  field: {
    minHeight: MIN_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[4],
    paddingVertical: space[3],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.page,
  },
  value: { flex: 1 },
});
