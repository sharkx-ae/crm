import Constants from 'expo-constants';
import { type Href, useRouter } from 'expo-router';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Screen } from '../components/layout/screen.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Card } from '../components/ui/card.tsx';
import { Icon } from '../components/ui/icon.tsx';
import { ListCard, ListRow } from '../components/ui/list-row.tsx';
import { Text } from '../components/ui/text.tsx';
import { initials, personColor } from '../lib/design/avatar.ts';
import { getEnv } from '../lib/env.ts';
import { t } from '../lib/i18n/index.ts';
import { menuFor } from '../lib/nav/menu.ts';
import { menuLabel } from '../lib/nav/menu-label.ts';
import { useAccess } from '../lib/nav/use-access.ts';
import { PUSH_ENABLED } from '../lib/push/flag.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { RequireSession } from '../lib/session/require-session.tsx';
import { colors, MIN_TARGET, radius, space } from '../theme/theme.ts';

// The Menu (M13 S1): who is signed in and which client project the app shows, then everything that is not a tab, by
// group (the rows come from lib/nav/menu.ts), then this phone's notifications, the privacy policy and sign out.
function MenuScreen() {
  const router = useRouter();
  const project = useProject();
  const { me, projectId } = useAccess();
  const webUrl = getEnv().webUrl;
  return (
    <Screen edges={['bottom']}>
      <Card style={styles.card}>
        <View style={styles.person}>
          <Avatar name={me.name || me.email} seed={me.userId} size={MIN_TARGET} />
          <View style={styles.flex}>
            <Text variant="bodyStrong" numberOfLines={2}>
              {me.email}
            </Text>
            <Text tone="muted">{t(`account.role.${me.role}`)}</Text>
          </View>
        </View>
        {project.status === 'ready' && project.project && project.canChoose ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('shell.menu.chooseProject', { name: project.project.name })}
            onPress={() => router.push('/project-picker')}
            style={styles.project}
          >
            <Avatar name={project.project.name} seed={project.project.id} size={26} />
            <Text numberOfLines={2} style={styles.flex}>
              {project.project.name}
            </Text>
            <Icon name="down" size={20} />
          </Pressable>
        ) : null}
        {project.status === 'ready' && !project.project ? (
          <Notice text={`${t('leads.picker.noneTitle')}. ${t('leads.picker.noneBody')}`} />
        ) : null}
      </Card>
      {project.status === 'loading' ? <LoadingState rows={2} /> : null}
      {project.status === 'error' ? (
        <ErrorState error={project.error} onRetry={project.reload} />
      ) : null}
      {menuFor(me, projectId).map(({ group, rows }) => (
        <View key={group} style={styles.group}>
          <Text variant="label" tone="muted" accessibilityRole="header">
            {t(`shell.group.${group}`)}
          </Text>
          <ListCard>
            {rows.map((row, i) => (
              <ListRow
                key={row.key}
                first={i === 0}
                icon={row.icon}
                title={menuLabel(row.key, me.role)}
                onPress={() => router.push(row.path as Href)}
              />
            ))}
          </ListCard>
        </View>
      ))}
      {PUSH_ENABLED || webUrl ? (
        <ListCard>
          {PUSH_ENABLED ? (
            <ListRow
              first
              icon="bell"
              title={t('notifications.title')}
              onPress={() => router.push('/notifications')}
            />
          ) : null}
          {webUrl ? (
            <ListRow
              first={!PUSH_ENABLED}
              link
              icon="lock"
              title={t('account.privacy')}
              onPress={() => void Linking.openURL(`${webUrl}/privacy`)}
            />
          ) : null}
        </ListCard>
      ) : null}
      {__DEV__ ? (
        <>
          <Button label={t('account.statesDemo')} onPress={() => router.push('/states-demo')} />
          <Button label={t('account.sheetDemo')} onPress={() => router.push('/sheet-demo')} />
        </>
      ) : null}
      <Button
        variant="danger"
        label={t('account.signOut')}
        onPress={() => router.push('/sign-out')}
      />
      <View>
        <Text tone="muted" style={styles.center}>
          {t('account.version', { version: Constants.expoConfig?.version ?? '0' })}
        </Text>
        <Text tone="muted" style={styles.center}>
          {t('common.poweredBy')}
        </Text>
      </View>
    </Screen>
  );
}

/** Initials in a circle. Decorative: the name or the email stands next to it. */
function Avatar({ name, seed, size }: { name: string; seed: string; size: number }) {
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: personColor(seed) },
      ]}
    >
      <Text
        variant="bodyStrong"
        tone="onAccent"
        allowFontScaling={false}
        style={size < MIN_TARGET ? styles.smallInitials : undefined}
      >
        {initials(name)}
      </Text>
    </View>
  );
}

export default function More() {
  return (
    <RequireSession>
      <MenuScreen />
    </RequireSession>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[3] },
  person: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  flex: { flex: 1 },
  project: {
    minHeight: MIN_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.page,
  },
  group: { gap: space[2] },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  smallInitials: { fontSize: 11, lineHeight: 14 },
  center: { textAlign: 'center' },
});
