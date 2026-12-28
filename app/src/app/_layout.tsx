import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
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

// The animated splash (M12) plays once per cold start, over whatever the session check decides to show. The native
// splash stays until the animated one has painted its first frame, so the hand-off has no flash. Ready = fonts are
// loaded (this tree only renders after that) and the stored session has been checked: a signed-in user lands on their
// screen, a signed-out one on sign-in, and a boot error shows its error screen once the splash leaves.
function Gate() {
  const { state, retryBoot } = useSession();
  const booting = state.status === 'booting';
  useLinkWords(state.status);
  const [splash, setSplash] = useState(true);
  const hideNative = useCallback(() => void SplashScreen.hideAsync().catch(() => undefined), []);
  const done = useCallback(() => setSplash(false), []);
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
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
      {splash ? <AnimatedSplash ready={!booting} onShown={hideNative} onDone={done} /> : null}
    </View>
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
  const { sizeClass } = useSizeClass();
  const sheet = sheetOptionsFor(sizeClass);
  const compactSheet = compactSheetOptionsFor(sizeClass);
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="code" options={{ ...pushedHeader, title: t('auth.code.title') }} />
      <Stack.Screen name="forgot-password" options={sheet} />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="sign-out" options={compactSheet} />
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
      <Stack.Screen name="support/index" options={{ ...pushedHeader, title: t('support.title') }} />
      <Stack.Screen
        name="support/new"
        options={{ ...pushedHeader, title: t('support.form.title') }}
      />
      <Stack.Screen
        name="support/[id]"
        options={{ ...pushedHeader, title: t('support.detail.title') }}
      />
      <Stack.Screen name="ticket-status" options={compactSheet} />
      <Stack.Screen name="contacts" options={{ ...pushedHeader, title: t('contacts.title') }} />
      <Stack.Screen
        name="contact/[id]"
        options={{ ...pushedHeader, title: t('contacts.profile.title') }}
      />
      <Stack.Screen name="contact-filter" options={sheet} />
      <Stack.Screen name="contact-delete" options={compactSheet} />
      <Stack.Screen name="pipeline" options={{ ...pushedHeader, title: t('pipeline.title') }} />
      <Stack.Screen name="pipeline-filters" options={sheet} />
      <Stack.Screen name="pipeline-move" options={sheet} />
      <Stack.Screen name="clients" options={{ ...pushedHeader, title: t('clients.title') }} />
      <Stack.Screen name="client-actions" options={compactSheet} />
      <Stack.Screen
        name="client-new"
        options={{ ...pushedHeader, title: t('clients.form.title') }}
      />
      <Stack.Screen
        name="client-edit"
        options={{ ...pushedHeader, title: t('clients.actions.edit') }}
      />
      <Stack.Screen name="lead-filters" options={sheet} />
      <Stack.Screen name="lead-mark" options={sheet} />
      <Stack.Screen name="lead-assign" options={sheet} />
      <Stack.Screen name="lead-note" options={sheet} />
      <Stack.Screen name="reports" options={{ ...pushedHeader, title: t('reports.title') }} />
      <Stack.Screen name="export-sheet" options={sheet} />
      <Stack.Screen name="reports-filters" options={sheet} />
      <Stack.Screen name="reports-range" options={compactSheet} />
      <Stack.Screen name="reports-sort" options={sheet} />
      <Stack.Screen
        name="integrations/index"
        options={{ ...pushedHeader, title: t('integrations.title.integrations') }}
      />
      <Stack.Screen name="integrations/[platform]" options={pushedHeader} />
      <Stack.Screen
        name="website-form"
        options={{ ...pushedHeader, title: t('integrations.snippet.title') }}
      />
      <Stack.Screen name="website-key" options={compactSheet} />
      <Stack.Screen name="whatsapp-connect" options={sheet} />
      <Stack.Screen name="setup-sign-in" options={pushedHeader} />
      <Stack.Screen name="setup-choose" options={pushedHeader} />
      <Stack.Screen name="setup-webhook" options={pushedHeader} />
      <Stack.Screen name="setup-fields" options={pushedHeader} />
      <Stack.Screen name="setup-target" options={sheet} />
      <Stack.Screen name="import-leads" options={pushedHeader} />
      <Stack.Screen name="integration-disconnect" options={sheet} />
      <Stack.Screen name="number-delete" options={sheet} />
      <Stack.Screen
        name="connections"
        options={{ ...pushedHeader, title: t('integrations.connections.title') }}
      />
      <Stack.Screen name="connections-filters" options={sheet} />
      <Stack.Screen
        name="settings/index"
        options={{ ...pushedHeader, title: t('projectSettings.title') }}
      />
      <Stack.Screen
        name="settings/client-users"
        options={{ ...pushedHeader, title: t('users.title') }}
      />
      <Stack.Screen name="user-invite" options={{ ...pushedHeader, title: t('users.title') }} />
      <Stack.Screen name="user-actions" options={compactSheet} />
      <Stack.Screen name="user-confirm" options={compactSheet} />
      <Stack.Screen name="team" options={{ ...pushedHeader, title: t('users.team.title') }} />
      <Stack.Screen
        name="settings/qualification"
        options={{ ...pushedHeader, title: t('qualification.title') }}
      />
      <Stack.Screen
        name="settings/client-type"
        options={{ ...pushedHeader, title: t('projectSettings.clientType.title') }}
      />
      <Stack.Screen
        name="settings/hours"
        options={{ ...pushedHeader, title: t('projectSettings.hours.title') }}
      />
      <Stack.Screen name="hours-time" options={sheet} />
      <Stack.Screen name="hours-zone" options={sheet} />
      <Stack.Screen
        name="settings/conversion"
        options={{ ...pushedHeader, title: t('conversion.title') }}
      />
      <Stack.Screen
        name="settings/stages"
        options={{ ...pushedHeader, title: t('stages.title') }}
      />
      <Stack.Screen name="stage-edit" options={sheet} />
      <Stack.Screen name="stage-actions" options={compactSheet} />
      <Stack.Screen name="stage-delete" options={sheet} />
      <Stack.Screen name="audit" options={{ ...pushedHeader, title: t('audit.title') }} />
      <Stack.Screen name="audit-filters" options={sheet} />
      <Stack.Screen name="project-picker" options={sheet} />
      <Stack.Screen name="inbox-numbers" options={sheet} />
      <Stack.Screen
        name="states-demo"
        options={{ ...pushedHeader, title: t('account.statesDemo') }}
      />
      <Stack.Screen name="sheet-demo" options={sheet} />
    </Stack>
  );
}
