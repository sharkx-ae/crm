import { StyleSheet, View } from 'react-native';
import { projectCity } from '../../contracts/projects.ts';
import { type ClientForm, NAME_MAX } from '../../lib/clients/form.ts';
import { t } from '../../lib/i18n/index.ts';
import { space } from '../../theme/theme.ts';
import { Chip } from '../ui/chip.tsx';
import { Text } from '../ui/text.tsx';
import { TextField } from '../ui/text-field.tsx';

export type Basics = Pick<ClientForm, 'name' | 'city' | 'industry'>;

/** Name, city and industry: the same three fields when a client project is created and when it is edited. */
export function BasicsFields({
  value,
  onChange,
  nameError,
  disabled,
}: {
  value: Basics;
  onChange: (patch: Partial<Basics>) => void;
  nameError: string | null;
  disabled: boolean;
}) {
  return (
    <>
      <TextField
        label={t('clients.form.name')}
        value={value.name}
        onChangeText={(name) => onChange({ name })}
        placeholder={t('clients.form.namePlaceholder')}
        maxLength={NAME_MAX}
        returnKeyType="next"
        error={nameError}
        editable={!disabled}
      />
      <View style={styles.group}>
        <Text variant="label" tone="muted">
          {t('clients.form.city')}
        </Text>
        <View style={styles.wrap}>
          {projectCity.options.map((city) => (
            <Chip
              key={city}
              label={t(`clients.city.${city}`)}
              selected={value.city === city}
              onPress={() => (disabled ? undefined : onChange({ city }))}
            />
          ))}
        </View>
      </View>
      <TextField
        label={t('clients.form.industry')}
        value={value.industry}
        onChangeText={(industry) => onChange({ industry })}
        placeholder={t('clients.form.industryPlaceholder')}
        maxLength={NAME_MAX}
        returnKeyType="next"
        editable={!disabled}
      />
    </>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[2] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
