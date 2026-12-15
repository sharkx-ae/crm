import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { sheetOptions } from '../components/layout/sheet.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { ToastProvider } from '../components/ui/toast.tsx';
import { ApiError } from '../lib/api/error.ts';
import { LeadsQueryProvider } from '../lib/data/leads-query.tsx';
import { t } from '../lib/i18n/index.ts';
import { useAppShield } from '../lib/privacy/use-app-shield.ts';
import { ProjectProvider } from '../lib/session/project-context.tsx';
import { SessionProvider, useSession } from '../lib/session/session-context.tsx';
import { fontAssets } from '../theme/fonts.ts';
import { colors, fonts } from '../theme/theme.ts';

// Hold the splash (the lockup on Deep Void) until the three typefaces are ready AND the stored session has been
// checked: no flash of system text, no flash of the sign-in screen for someone who is signed in.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  useAppShield();
  const [loaded, error] = useFonts(fontAssets);
  if (!loaded && !error) return null;
  return (
    <SessionProvider>
      <ProjectProvider>
        <LeadsQueryProvider>
          <ToastProvider>
            <StatusBar style="light" />
            <Gate />
          </ToastProvider>
        </LeadsQueryProvider>
      </ProjectProvider>
    </SessionProvider>
  );
}

function Gate() {
  const { state, retryBoot } = useSession();
  const booting = state.status === 'booting';
  useEffect(() => {
    if (!booting) SplashScreen.hideAsync();
  }, [booting]);
  if (booting) return <View style={{ flex: 1, backgroundColor: colors.page }} />;
  if (state.status === 'bootError') {
    return (
      <Screen>
        <ErrorState error={new ApiError('INTERNAL', 0, { kind: 'network' })} onRetry={retryBoot} />
      </Screen>
    );
  }
  return <RootStack />;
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
      <Stack.Screen name="code" options={{ ...pushedHeader, title: t('auth.code.title') }} />
      <Stack.Screen name="forgot-password" options={sheetOptions} />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="sign-out" options={sheetOptions} />
      <Stack.Screen name="more" options={{ ...pushedHeader, title: t('account.title') }} />
      <Stack.Screen
        name="lead/[id]"
        options={{ ...pushedHeader, title: t('leads.detail.title') }}
      />
      <Stack.Screen
        name="chat/[id]"
        options={{ ...pushedHeader, title: t('inbox.thread.title') }}
      />
      <Stack.Screen
        name="task/[id]"
        options={{ ...pushedHeader, title: t('tasks.detail.title') }}
      />
      <Stack.Screen name="lead-filters" options={sheetOptions} />
      <Stack.Screen name="lead-mark" options={sheetOptions} />
      <Stack.Screen name="lead-assign" options={sheetOptions} />
      <Stack.Screen name="lead-note" options={sheetOptions} />
      <Stack.Screen name="project-picker" options={sheetOptions} />
      <Stack.Screen
        name="states-demo"
        options={{ ...pushedHeader, title: t('account.statesDemo') }}
      />
      <Stack.Screen name="sheet-demo" options={sheetOptions} />
    </Stack>
  );
}
