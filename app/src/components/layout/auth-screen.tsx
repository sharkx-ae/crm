import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { keyboardPadding } from '../../lib/a11y/keyboard-padding.ts';
import { useKeyboardHeight } from '../../lib/a11y/use-keyboard-height.ts';
import { t } from '../../lib/i18n/index.ts';
import { space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { YanLogo } from '../brand/yan-logo.tsx';
import { Text } from '../ui/text.tsx';
import { formColumn } from './column.ts';

// Sign-in and the emailed code, laid out as the web's auth pages are at phone width: an Indigo cover (white logo, the
// tagline, "Powered by SHARKX") and under it the form, centred in the room that is left. With the keyboard open the
// cover keeps only the logo, so the button stays in view.
export function AuthScreen({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const white = colors.yan.white;
  const open = keyboard > 0;
  return (
    <View style={[styles.page, { paddingBottom: keyboardPadding(keyboard, insets.bottom) }]}>
      {/* The cover is Indigo in both themes. */}
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View
          style={[
            styles.cover,
            {
              paddingTop: insets.top + (open ? space[3] : space[6]),
              paddingBottom: open ? space[3] : space[6],
              paddingStart: insets.left + space[6],
              paddingEnd: insets.right + space[6],
            },
          ]}
        >
          <YanLogo width={open ? 120 : 200} color={white} label={t('common.appName')} />
          {open ? null : (
            <>
              <Text variant="title" style={{ color: white }}>
                {t('common.tagline')}
              </Text>
              <Text variant="label" style={{ color: white }}>
                {t('common.poweredBy')}
              </Text>
            </>
          )}
        </View>
        <View style={[styles.body, { paddingBottom: insets.bottom + space[6] }]}>
          <View style={[styles.form, formColumn]}>
            <View style={styles.head}>
              <Text variant="title" accessibilityRole="header">
                {title}
              </Text>
              <Text tone="muted">{subtitle}</Text>
            </View>
            {children}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: colors.page },
    scroll: { flexGrow: 1 },
    cover: { backgroundColor: colors.yan.indigo, gap: space[5] },
    body: {
      flexGrow: 1,
      justifyContent: 'center',
      paddingTop: space[6],
      paddingHorizontal: space[6],
    },
    form: { gap: space[5] },
    head: { gap: space[2] },
  }),
);
