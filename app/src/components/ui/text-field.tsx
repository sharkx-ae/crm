import { type ComponentProps, useState } from 'react';
import { StyleSheet, TextInput, type TextInputProps, View } from 'react-native';
import { fonts, MAX_FONT_SCALE, MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { ErrorText } from './error-text.tsx';
import { Text } from './text.tsx';

// A labelled field: radius 14, a 3 px focus ring from the `focus` role, the error as a danger border plus a line of
// text in ink (danger is never text colour). The label is read by screen readers as the field's name.
export type TextFieldProps = Omit<TextInputProps, 'style'> & {
  label: string;
  error?: string | null;
  multiline?: boolean;
  /** A phone number or an email address: written from left to right in every language. */
  ltr?: boolean;
  /** React 19: a ref is an ordinary prop. */
  ref?: ComponentProps<typeof TextInput>['ref'];
};

export function TextField({
  label,
  error,
  multiline,
  ltr,
  onFocus,
  onBlur,
  ref,
  ...rest
}: TextFieldProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text variant="label" tone="muted">
        {label}
      </Text>
      <View style={[styles.ring, focused && styles.ringOn]}>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          placeholderTextColor={colors.inkMuted}
          selectionColor={colors.accent}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          multiline={multiline}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[
            styles.input,
            multiline && styles.multi,
            ltr && styles.ltr,
            error ? styles.err : null,
          ]}
          {...rest}
        />
      </View>
      {error ? <ErrorText text={error} /> : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    wrap: { gap: space[2] },
    // The ring's room lies outside the field, so the field's edges stand in line with everything else (M24 S2).
    ring: {
      borderRadius: radius.control + 3,
      borderWidth: 3,
      borderColor: 'transparent',
      marginHorizontal: -3,
    },
    ringOn: { borderColor: colors.focus },
    input: {
      minHeight: MIN_TARGET,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      backgroundColor: colors.field,
      color: colors.ink,
      fontFamily: fonts.text,
      fontSize: 16,
      paddingHorizontal: space[4],
      paddingVertical: space[3],
    },
    multi: { minHeight: 120, textAlignVertical: 'top' },
    ltr: { writingDirection: 'ltr' },
    err: { borderColor: colors.danger },
  }),
);
