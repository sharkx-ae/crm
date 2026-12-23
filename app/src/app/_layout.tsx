import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { Screen } from '../components/layout/screen.tsx';
import { sheetOptionsFor } from '../components/layout/sheet.tsx';
import { PushBridge } from '../components/push/push-bridge.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { ToastProvider } from '../components/ui/toast.tsx';
import { ApiError } from '../lib/api/error.ts';
import { LeadsQueryProvider } from '../lib/data/leads-query.tsx';
import { t } from '../lib/i18n/index.ts';
import { useSizeClass } from '../lib/layout/use-size-class.ts';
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
  return (
    <>
      <PushBridge />
      <RootStack />
    </>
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
  // M9: a sheet is a bottom sheet on a phone and a centred dialog from 600 pt wide (read from the window, so it follows
  // rotation, split-screen and a fold).
  const sheet = sheetOptionsFor(useSizeClass().sizeClass);
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="code" options={{ ...pushedHeader, title: t('auth.code.title') }} />
      <Stack.Screen name="forgot-password" options={sheet} />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="sign-out" options={sheet} />
      <Stack.Screen name="more" options={{ ...pushedHeader, title: t('account.title') }} />
      <Stack.Screen
        name="notifications"
        options={{ ...pushedHeader, title: t('notifications.title') }}
      />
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
      <Stack.Screen name="lead-filters" options={sheet} />
      <Stack.Screen name="lead-mark" options={sheet} />
      <Stack.Screen name="lead-assign" options={sheet} />
      <Stack.Screen name="lead-note" options={sheet} />
      <Stack.Screen name="project-picker" options={sheet} />
      <Stack.Screen
        name="states-demo"
        options={{ ...pushedHeader, title: t('account.statesDemo') }}
      />
      <Stack.Screen name="sheet-demo" options={sheet} />
    </Stack>
  );
}
