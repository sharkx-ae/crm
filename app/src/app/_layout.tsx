import { useFonts } from 'expo-font';
import { NavigationBar } from 'expo-navigation-bar';
import { DarkTheme, DefaultTheme, ThemeProvider as NavigationTheme, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useCallback, useEffect, useState } from 'react';
import { Appearance, View } from 'react-native';
import { AnimatedSplash } from '../components/brand/animated-splash.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { compactSheetOptionsFor, sheetOptionsFor } from '../components/layout/sheet.tsx';
import { PushBridge } from '../components/push/push-bridge.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { ToastProvider } from '../components/ui/toast.tsx';
import { ApiError } from '../lib/api/error.ts';
import { LeadsQueryProvider } from '../lib/data/leads-query.tsx';
import { t } from '../lib/i18n/index.ts';
import { useLinkWords } from '../lib/integrations/use-link-words.ts';
import { useSizeClass } from '../lib/layout/use-size-class.ts';
import { useAppShield } from '../lib/privacy/use-app-shield.ts';
import { PUSH_ENABLED } from '../lib/push/flag.ts';
import { ProjectProvider } from '../lib/session/project-context.tsx';
import { secureThemeStore } from '../lib/session/secure-token-store.ts';
import { SessionProvider, useSession } from '../lib/session/session-context.tsx';
import { barStyle } from '../lib/theme/bar-style.ts';
import { readTheme } from '../lib/theme/theme-choice.ts';
import { fontAssets } from '../theme/fonts.ts';
import { type Colors, fonts, type ThemeName } from '../theme/theme.ts';
import { ThemeProvider, ThemeScope, useTheme } from '../theme/theme-context.tsx';

// Hold the splash (the lockup on Deep Void) until the three typefaces are ready AND the stored session has been
// checked: no flash of system text, no flash of the sign-in screen for someone who is signed in.
SplashScreen.preventAutoHideAsync();

const saveTheme = (name: ThemeName) => void secureThemeStore.set(name);

export default function RootLayout() {
  useAppShield();
  const [loaded, error] = useFonts(fontAssets);
  // The kept theme is read before the first screen shows, while the native splash is still up: no flash (M24 S1).
  const [theme, setTheme] = useState<ThemeName | null>(null);
  useEffect(() => {
    void readTheme(secureThemeStore).then(setTheme);
  }, []);
  if ((!loaded && !error) || !theme) return null;
  return (
    <ThemeProvider initial={theme} save={saveTheme}>
      <SessionProvider>
        <ProjectProvider>
          <LeadsQueryProvider>
            <ToastProvider>
              <Gate />
            </ToastProvider>
          </LeadsQueryProvider>
        </ProjectProvider>
      </SessionProvider>
    </ThemeProvider>
  );
}

// Everything the system draws follows the app's theme, not the phone's (M24 S1): the status bar icons, Android's
// navigation buttons, the keyboard, the system dialogs, the window behind the screens and the router's own surfaces.
// The opening animation is always dark, so the bars stay light until it has left.
function SystemTheme({ splash, children }: { splash: boolean; children: React.ReactNode }) {
  const { name, colors } = useTheme();
  useEffect(() => {
    Appearance.setColorScheme?.(name); // not in the web preview
    void SystemUI.setBackgroundColorAsync(colors.page).catch(() => undefined);
  }, [name, colors.page]);
  const base = name === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <NavigationTheme
      value={{
        ...base,
        colors: {
          ...base.colors,
          primary: colors.accent,
          background: colors.page,
          card: colors.panel,
          text: colors.ink,
          border: colors.line,
          notification: colors.accent, // the library's own badges: never its red
        },
      }}
    >
      <StatusBar style={barStyle(name, splash)} />
      <NavigationBar style={barStyle(name, splash)} />
      {children}
    </NavigationTheme>
  );
}

// The animated splash (M12) plays once per cold start, over whatever the session check decides to show. The native
// splash stays until the animated one has painted its first frame, so the hand-off has no flash. Ready = fonts are
// loaded (this tree only renders after that) and the stored session has been checked: a signed-in user lands on their
// screen, a signed-out one on sign-in, and a boot error shows its error screen once the splash leaves.
function Gate() {
  const { colors } = useTheme();
  const { state, retryBoot } = useSession();
  const booting = state.status === 'booting';
  useLinkWords(state.status);
  const [splash, setSplash] = useState(true);
  const hideNative = useCallback(() => void SplashScreen.hideAsync().catch(() => undefined), []);
  const done = useCallback(() => setSplash(false), []);
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <SystemTheme splash={splash}>
        {booting ? null : state.status === 'bootError' ? (
          <Screen>
            <ErrorState
              error={new ApiError('INTERNAL', 0, { kind: 'network' })}
              onRetry={retryBoot}
            />
          </Screen>
        ) : (
          <>
            {PUSH_ENABLED ? <PushBridge /> : null}
            <RootStack />
          </>
        )}
      </SystemTheme>
      {splash ? (
        <ThemeScope name="dark">
          <AnimatedSplash ready={!booting} onShown={hideNative} onDone={done} />
        </ThemeScope>
      ) : null}
    </View>
  );
}

// Pushed screens use the system header (swipe-back on iOS, system Back on Android), only coloured by the brand.
const pushedHeader = (colors: Colors) =>
  ({
    headerShown: true,
    headerStyle: { backgroundColor: colors.page },
    headerTintColor: colors.ink,
    headerTitleStyle: { fontFamily: fonts.displayStrong },
    headerShadowVisible: false,
    headerBackButtonDisplayMode: 'minimal',
  }) as const;

function RootStack() {
  const { colors } = useTheme();
  // M9: a sheet is a bottom sheet on a phone and a centred dialog from 600 pt wide (read from the window, so it follows
  // rotation, split-screen and a fold).
  const { sizeClass } = useSizeClass();
  const sheet = sheetOptionsFor(sizeClass, colors);
  const compactSheet = compactSheetOptionsFor(sizeClass, colors);
  const header = pushedHeader(colors);
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="code" options={{ ...header, title: t('auth.code.title') }} />
      <Stack.Screen name="forgot-password" options={sheet} />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="sign-out" options={compactSheet} />
      <Stack.Screen name="more" options={{ ...header, title: t('account.title') }} />
      <Stack.Screen name="notifications" options={{ ...header, title: t('notifications.title') }} />
      <Stack.Screen name="lead/[id]" options={{ ...header, title: t('leads.detail.title') }} />
      <Stack.Screen name="lead-actions" options={compactSheet} />
      <Stack.Screen name="lead-edit" options={{ ...header, title: t('leads.edit.title') }} />
      <Stack.Screen name="appointment-pick" options={compactSheet} />
      <Stack.Screen name="lead-delete" options={compactSheet} />
      <Stack.Screen name="chat/[id]" options={{ ...header, title: t('inbox.thread.title') }} />
      <Stack.Screen name="task/[id]" options={{ ...header, title: t('tasks.detail.title') }} />
      <Stack.Screen name="support/index" options={{ ...header, title: t('support.title') }} />
      <Stack.Screen name="support/new" options={{ ...header, title: t('support.form.title') }} />
      <Stack.Screen name="support/[id]" options={{ ...header, title: t('support.detail.title') }} />
      <Stack.Screen name="ticket-status" options={compactSheet} />
      <Stack.Screen name="contacts" options={{ ...header, title: t('contacts.title') }} />
      <Stack.Screen
        name="contact/[id]"
        options={{ ...header, title: t('contacts.profile.title') }}
      />
      <Stack.Screen name="contact-filter" options={sheet} />
      <Stack.Screen name="contact-delete" options={compactSheet} />
      <Stack.Screen name="pipeline" options={{ ...header, title: t('pipeline.title') }} />
      <Stack.Screen name="pipeline-filters" options={sheet} />
      <Stack.Screen name="pipeline-move" options={sheet} />
      <Stack.Screen name="clients" options={{ ...header, title: t('clients.title') }} />
      <Stack.Screen name="client-actions" options={compactSheet} />
      <Stack.Screen name="client-new" options={{ ...header, title: t('clients.form.title') }} />
      <Stack.Screen name="client-edit" options={{ ...header, title: t('clients.actions.edit') }} />
      <Stack.Screen name="lead-filters" options={sheet} />
      <Stack.Screen name="lead-mark" options={sheet} />
      <Stack.Screen name="lead-assign" options={sheet} />
      <Stack.Screen name="lead-note" options={sheet} />
      <Stack.Screen name="reports" options={{ ...header, title: t('reports.title') }} />
      <Stack.Screen name="export-sheet" options={sheet} />
      <Stack.Screen name="reports-filters" options={sheet} />
      <Stack.Screen name="reports-range" options={compactSheet} />
      <Stack.Screen name="reports-sort" options={sheet} />
      <Stack.Screen
        name="integrations/index"
        options={{ ...header, title: t('integrations.title.integrations') }}
      />
      <Stack.Screen name="integrations/[platform]" options={header} />
      <Stack.Screen
        name="website-form"
        options={{ ...header, title: t('integrations.snippet.title') }}
      />
      <Stack.Screen name="website-key" options={compactSheet} />
      <Stack.Screen name="whatsapp-connect" options={sheet} />
      <Stack.Screen name="setup-sign-in" options={header} />
      <Stack.Screen name="setup-choose" options={header} />
      <Stack.Screen name="setup-webhook" options={header} />
      <Stack.Screen name="setup-fields" options={header} />
      <Stack.Screen name="setup-target" options={sheet} />
      <Stack.Screen name="import-leads" options={header} />
      <Stack.Screen name="integration-disconnect" options={sheet} />
      <Stack.Screen name="number-delete" options={sheet} />
      <Stack.Screen
        name="connections"
        options={{ ...header, title: t('integrations.connections.title') }}
      />
      <Stack.Screen name="connections-filters" options={sheet} />
      <Stack.Screen
        name="settings/index"
        options={{ ...header, title: t('projectSettings.title') }}
      />
      <Stack.Screen name="settings/client-users" options={{ ...header, title: t('users.title') }} />
      <Stack.Screen name="user-invite" options={{ ...header, title: t('users.title') }} />
      <Stack.Screen name="user-actions" options={compactSheet} />
      <Stack.Screen name="user-confirm" options={compactSheet} />
      <Stack.Screen name="team" options={{ ...header, title: t('users.team.title') }} />
      <Stack.Screen
        name="settings/qualification"
        options={{ ...header, title: t('qualification.title') }}
      />
      <Stack.Screen
        name="settings/client-type"
        options={{ ...header, title: t('projectSettings.clientType.title') }}
      />
      <Stack.Screen
        name="settings/hours"
        options={{ ...header, title: t('projectSettings.hours.title') }}
      />
      <Stack.Screen name="hours-time" options={sheet} />
      <Stack.Screen name="hours-zone" options={sheet} />
      <Stack.Screen
        name="settings/conversion"
        options={{ ...header, title: t('conversion.title') }}
      />
      <Stack.Screen name="settings/stages" options={{ ...header, title: t('stages.title') }} />
      <Stack.Screen name="stage-edit" options={sheet} />
      <Stack.Screen name="stage-actions" options={compactSheet} />
      <Stack.Screen name="stage-delete" options={sheet} />
      <Stack.Screen name="audit" options={{ ...header, title: t('audit.title') }} />
      <Stack.Screen name="audit-filters" options={sheet} />
      <Stack.Screen name="project-picker" options={sheet} />
      <Stack.Screen name="inbox-numbers" options={sheet} />
      <Stack.Screen name="states-demo" options={{ ...header, title: t('account.statesDemo') }} />
      <Stack.Screen name="sheet-demo" options={sheet} />
    </Stack>
  );
}
