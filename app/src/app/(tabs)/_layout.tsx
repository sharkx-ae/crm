import { Tabs } from 'expo-router';
import { useEffect } from 'react';
import { type ColorValue, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OfflineBanner } from '../../components/states/offline-banner.tsx';
import { Icon, type IconName } from '../../components/ui/icon.tsx';
import { inboxStore, useInboxVersion, useUnreadChats } from '../../lib/data/inbox-store.ts';
import { t } from '../../lib/i18n/index.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { RequireSession } from '../../lib/session/require-session.tsx';
import type { TabId } from '../../lib/session/role-tabs.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { fonts, space } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';

const TAB_BAR_HEIGHT = 49; // the navigation library's own default, without the bottom inset

const ICON: Record<TabId, IconName> = {
  overview: 'overview',
  leads: 'userplus',
  inbox: 'inbox',
  tasks: 'tasks',
};

const screen = (id: TabId) => ({
  title: t(`shell.tabs.${id}`),
  tabBarAccessibilityLabel: t(`shell.tabs.${id}`),
  tabBarIcon: ({ color, focused }: { color: ColorValue; focused: boolean }) => (
    <Icon name={ICON[id]} color={color} filled={focused} />
  ),
});

// Bottom tabs: Overview, Leads, Inbox and Tasks for every role (R16: a client's own users work on tasks too). Icon plus
// a text label under every icon; the selected tab is the accent colour with a filled icon.
/** Keeps the Inbox tab's unread count fresh: when the client project changes, when a chat was read, every minute. */
function useInboxBadge() {
  const { api } = useSession();
  const project = useProject();
  const version = useInboxVersion();
  const projectId = project.status === 'ready' ? (project.project?.id ?? null) : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` re-asks after a chat was read
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    const ask = () =>
      api
        .inboxSummary(projectId)
        .then((s) => live && inboxStore.setUnread(s.unreadChats))
        .catch(() => undefined); // a badge must never raise an error
    void ask();
    const id = setInterval(ask, 60_000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [api, projectId, version]);
  return useUnreadChats();
}

export default function TabsLayout() {
  const { colors } = useTheme();
  const unread = useInboxBadge();
  // A little air under the tab labels, above the phone's own navigation bar or home indicator.
  const insets = useSafeAreaInsets();
  const bottom = insets.bottom + space[2];
  return (
    <RequireSession>
      <View style={{ flex: 1, backgroundColor: colors.page }}>
        <OfflineBanner />
        <Tabs
          screenOptions={{
            headerShown: false,
            sceneStyle: { backgroundColor: colors.page },
            tabBarActiveTintColor: colors.accent,
            tabBarInactiveTintColor: colors.inkMuted,
            // The unread count in the theme's own colours, not the navigation library's red (M24 S1).
            tabBarBadgeStyle: { backgroundColor: colors.accent, color: colors.onFill },
            tabBarLabelStyle: { fontFamily: fonts.textMedium, fontSize: 12 },
            tabBarStyle: {
              backgroundColor: colors.panel,
              borderTopColor: colors.line,
              height: TAB_BAR_HEIGHT + bottom,
              paddingBottom: bottom,
            },
          }}
        >
          <Tabs.Screen name="overview" options={screen('overview')} />
          <Tabs.Screen name="leads" options={screen('leads')} />
          <Tabs.Screen
            name="inbox"
            options={{ ...screen('inbox'), tabBarBadge: unread > 0 ? unread : undefined }}
          />
          <Tabs.Screen name="tasks" options={screen('tasks')} />
        </Tabs>
      </View>
    </RequireSession>
  );
}
