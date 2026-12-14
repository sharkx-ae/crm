import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { sheetOptions } from '../components/layout/sheet.tsx';
import { t } from '../lib/i18n/index.ts';
import { SessionProvider } from '../lib/session/session-context.tsx';
import { fontAssets } from '../theme/fonts.ts';
import { colors, fonts } from '../theme/theme.ts';

// Hold the splash (the lockup on Deep Void) until the three typefaces are ready: no flash of system text.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts(fontAssets);
  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);
  if (!loaded && !error) return null;
  return (
    <SessionProvider>
      <StatusBar style="light" />
      <RootStack />
    </SessionProvider>
  );
}

// Pushed screens use the system header (swipe-back on iOS, system Back on Android), only coloured by the brand.
const pushedHeader = {
  headerShown: true,
  headerStyle: { backgroundColor: colors.page },
  headerTintColor: colors.ink,
  headerTitleStyle: { fontFamily: fonts.displayStrong },
  headerShadowVisible: false,
  headerBackButtonDisplayMode: 'minimal',
} as const;

function RootStack() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="more" options={{ ...pushedHeader, title: t('account.title') }} />
      <Stack.Screen
        name="states-demo"
        options={{ ...pushedHeader, title: t('account.statesDemo') }}
      />
      <Stack.Screen name="sheet-demo" options={sheetOptions} />
    </Stack>
  );
}
