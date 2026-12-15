import { Tabs } from 'expo-router';
import { useEffect } from 'react';
import { type ColorValue, View } from 'react-native';
import { Icon, type IconName } from '../../components/ui/icon.tsx';
import { OfflineBanner } from '../../components/states/offline-banner.tsx';
import { t } from '../../lib/i18n/index.ts';
import { inboxStore, useInboxVersion, useUnreadChats } from '../../lib/data/inbox-store.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { RequireSession } from '../../lib/session/require-session.tsx';
import type { TabId } from '../../lib/session/role-tabs.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { colors, fonts } from '../../theme/theme.ts';

const ICON: Record<TabId, IconName> = {
  overview: 'overview',
  leads: 'leads',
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

// Bottom tabs: Overview, Leads, Inbox, and Tasks for staff only (a client never sees it). Icon plus a text label under
// every icon; the selected tab is the accent colour with a filled icon.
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
  const unread = useInboxBadge();
  const { state } = useSession();
  const staff = state.status === 'signedIn' && state.me.role !== 'client';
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
            tabBarLabelStyle: { fontFamily: fonts.textMedium, fontSize: 12 },
            tabBarStyle: { backgroundColor: colors.panel, borderTopColor: colors.line },
          }}
        >
          <Tabs.Screen name="overview" options={screen('overview')} />
          <Tabs.Screen name="leads" options={screen('leads')} />
          <Tabs.Screen
            name="inbox"
            options={{ ...screen('inbox'), tabBarBadge: unread > 0 ? unread : undefined }}
          />
          {/* Clients never see Tasks: the tab is removed from the bar and from the routes (href: null) */}
          <Tabs.Screen
            name="tasks"
            options={{ ...screen('tasks'), href: staff ? undefined : null }}
          />
        </Tabs>
      </View>
    </RequireSession>
  );
}
