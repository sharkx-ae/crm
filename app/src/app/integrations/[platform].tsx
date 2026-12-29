import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { ConnectOnWeb } from '../../components/integrations/connect-on-web.tsx';
import { HealthPill } from '../../components/integrations/health-pill.tsx';
import { NotFoundScreen } from '../../components/layout/not-found.tsx';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { SourceMark } from '../../components/leads/source-mark.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { OfflineNotice } from '../../components/states/offline-banner.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Card } from '../../components/ui/card.tsx';
import { Text } from '../../components/ui/text.tsx';
import type { HubCard } from '../../contracts/hub.ts';
import type { WaNumber } from '../../contracts/whatsapp.ts';
import { useIntegrations } from '../../lib/data/integrations-store.ts';
import { useResource } from '../../lib/data/use-resource.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { noteText, numberName, platformOf, reasonText } from '../../lib/integrations/cards.ts';
import { connectorView } from '../../lib/integrations/open-connection.ts';
import {
  accountsIn,
  needsAccountCheck,
  needsFormCount,
  needsSignIn,
  offersDisconnect,
  type SetupEntry,
  setupEntry,
  type TwoPart,
} from '../../lib/integrations/setup.ts';
import { canSignInHere, signInOffer } from '../../lib/integrations/sign-in.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';
import { useClose } from '../../lib/nav/use-close.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { useMe, useSession } from '../../lib/session/session-context.tsx';
import { space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';

// One connector (M16 S1): its health and note, the facts, and Disconnect. WhatsApp lists its numbers, each with its own
// Disconnect and, for staff, Delete. A signed-in connection offers its setup steps here (M16 S3). Connect and Reconnect
// sign in from the app when the api allows it and the phone can do it safely, else on the web (M16 S2, M20).
export default function IntegrationRoute() {
  const { platform: raw, projectId: wanted } = useLocalSearchParams<{
    platform: string;
    projectId?: string;
  }>();
  const platform = platformOf(String(raw ?? ''));
  return (
    <RequireRoute path="/integrations">
      {platform ? (
        <>
          <Stack.Screen
            options={{
              headerTitle: () => <ProjectTitle title={t(`integrations.platform.${platform}`)} />,
            }}
          />
          <Detail platform={platform} wanted={wanted} />
        </>
      ) : (
        <NotFoundScreen />
      )}
    </RequireRoute>
  );
}

// `wanted` is the client project the person opened this from (a row in Connections). Its connector is shown only once
// that project is the chosen one: never the old project's under another name (M23-17).
function Detail({ platform, wanted }: { platform: HubCard['platform']; wanted?: string }) {
  const project = useProject();
  const view = connectorView(project, wanted);
  if (view === 'show' && project.status === 'ready' && project.project) {
    const id = project.project.id;
    return <Loaded key={id} projectId={id} platform={platform} />;
  }
  // Another client project is open than the one this was opened for: say so, and the way back.
  if (view === 'wrongProject') return <WrongProject />;
  return (
    <Screen edges={['bottom']}>
      {project.status === 'error' ? (
        <ErrorState error={project.error} onRetry={project.reload} />
      ) : project.status === 'ready' ? (
        <EmptyState
          icon="leads"
          title={t('leads.picker.noneTitle')}
          body={t('leads.picker.noneBody')}
        />
      ) : (
        <LoadingState rows={2} />
      )}
    </Screen>
  );
}

function WrongProject() {
  const close = useClose('/integrations');
  return (
    <Screen edges={['bottom']}>
      <EmptyState
        icon="plug"
        title={t('integrations.wrongProject.title')}
        body={t('integrations.wrongProject.body')}
        actionLabel={t('integrations.wrongProject.back')}
        onAction={close}
      />
    </Screen>
  );
}

function Loaded({ projectId, platform }: { projectId: string; platform: HubCard['platform'] }) {
  const styles = useStyles();
  const router = useRouter();
  const { api } = useSession();
  const offline = useOffline();
  const staff = useMe().role !== 'client';
  const { version } = useIntegrations();
  const hub = useResource(`${projectId}:${platform}`, () => api.integrations(projectId));
  const numbers = useResource(`${projectId}:${platform}:numbers`, () =>
    platform === 'whatsapp'
      ? api.waNumbers(projectId).then((r) => ({ numbers: r.numbers }))
      : Promise.resolve(null),
  );
  const card = hub.status === 'ready' ? hub.data.cards.find((c) => c.platform === platform) : null;
  // How many forms are connected tells "Continue" from "Change" (M16 S3). Asked for only where a setup can be offered.
  const counted = card ? needsFormCount(card) : false;
  const forms = useResource(`${projectId}:${platform}:forms:${counted}`, () =>
    counted
      ? api.connectedForms(projectId, platform).then((r) => ({ count: r.forms.length }))
      : Promise.resolve(null),
  );
  // Signed in on the web, but the account not chosen yet: the api still says "not connected", and only its list of accounts
  // tells. No sign-in, or one the platform no longer accepts: nothing to continue here, and the web is the way.
  const unsure = card ? needsAccountCheck(card) : false;
  const accounts = useResource(`${projectId}:${platform}:accounts:${unsure}`, () =>
    unsure
      ? api
          .integrationChoices(projectId, platform)
          .then((r) => ({ waiting: accountsIn(r.choices, platform as TwoPart).length > 0 }))
      : Promise.resolve(null),
  );
  const checking = unsure && accounts.status === 'loading';
  // The list could not be read. A sign-in the platform refuses is still kept: the web is the way, and it can be taken apart
  // here. Any other failure says nothing about the sign-in, so the screen offers to look again, not to connect anew.
  const checkError = unsure && accounts.status === 'error' ? accounts.error : null;
  const refused = needsSignIn(checkError);
  // A count that could not be read still offers Change; while it is being read nothing is offered, so no button changes
  // its word under a finger.
  const known = counted && forms.status === 'ready' ? forms.data : null;
  const entry =
    card && (!counted || known || forms.status === 'error')
      ? setupEntry(card, known?.count ?? null, accounts.data?.waiting)
      : null;
  // Signing in (M16 S2): Connect, or Reconnect where the web offers it.
  const offer = card
    ? signInOffer(card, {
        continues: entry?.kind === 'continue',
        unknown: checking || (checkError !== null && !refused),
      })
    : null;
  // Switched on in the api, and a phone that can be sure of the way back (M20 S4). Else the web.
  const inApp =
    hub.status === 'ready' &&
    hub.data.phoneSignIn === true &&
    canSignInHere(Platform.OS, Platform.Version);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([hub.refresh(), numbers.refresh(), forms.refresh(), accounts.refresh()]);
    setRefreshing(false);
  }, [hub.refresh, numbers.refresh, forms.refresh, accounts.refresh]);
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current !== version) {
      seen.current = version;
      void hub.refresh();
      void numbers.refresh();
      void forms.refresh();
      void accounts.refresh();
    }
  }, [version, hub.refresh, numbers.refresh, forms.refresh, accounts.refresh]);

  const openSetup = (screen: '/setup-choose' | '/setup-webhook') =>
    router.push({
      pathname: screen,
      params: {
        platform,
        projectId,
        ...(entry ? { step: entry.step } : {}),
        ...(entry?.kind === 'continue' ? { first: '1' } : {}), // a first setup ends with "is connected"
      },
    });
  const disconnect = (numberId?: string) =>
    router.push({
      pathname: '/integration-disconnect',
      params: { projectId, platform, ...(numberId ? { numberId } : {}) },
    });
  const onComputer = () => router.push({ pathname: '/whatsapp-connect', params: { projectId } });
  const remove = (n: WaNumber) =>
    router.push({
      pathname: '/number-delete',
      params: { projectId, numberId: n.id },
    });

  return (
    <Screen
      edges={['bottom']}
      onRefresh={refresh}
      refreshing={refreshing}
      header={offline ? <OfflineNotice /> : undefined}
    >
      {hub.status === 'loading' ? <LoadingState rows={2} /> : null}
      {hub.status === 'error' ? <ErrorState error={hub.error} onRetry={hub.reload} /> : null}
      {hub.status === 'ready' && !card ? (
        <EmptyState icon="info" title={t('integrations.unknownPlatform')} body="" />
      ) : null}
      {card ? (
        <>
          <Card style={styles.head}>
            <View style={styles.row}>
              <SourceMark source={card.platform} size={48} />
              <View style={styles.flex}>
                <Text variant="bodyStrong" numberOfLines={2}>
                  {t(`integrations.platform.${card.platform}`)}
                </Text>
                <HealthPill status={card.status} />
                {entry?.kind === 'continue' ? (
                  <Text tone="muted">{t('integrations.hub.unfinished')}</Text>
                ) : null}
              </View>
            </View>
            <Note card={card} />
          </Card>
          <Facts card={card} />
          {entry ? <Setup entry={entry} onOpen={openSetup} /> : null}
          {platform === 'whatsapp' ? (
            <Numbers
              state={numbers}
              staff={staff}
              offline={offline}
              onReconnect={onComputer}
              onDisconnect={(n) => disconnect(n.id)}
              onDelete={remove}
            />
          ) : null}
          {platform === 'website' ? (
            <Button
              variant="primary"
              label={t('integrations.snippet.openForm')}
              onPress={() => router.push('/website-form')}
            />
          ) : null}
          {platform === 'csv' ? (
            <Button
              variant="primary"
              icon="upload"
              label={t('integrations.import.button')}
              onPress={() => router.push('/import-leads')}
            />
          ) : null}
          {platform === 'whatsapp' ? (
            <Button
              variant="primary"
              label={t('integrations.whatsapp.computer.button')}
              onPress={onComputer}
            />
          ) : null}
          {checkError && !refused ? (
            <ErrorState error={checkError} onRetry={accounts.reload} />
          ) : null}
          {offer && inApp ? (
            <Button
              variant={entry?.kind === 'continue' ? 'secondary' : 'primary'}
              label={t(`integrations.signIn.${offer}`)}
              disabled={offline}
              accessibilityHint={offline ? t('integrations.offlineReason') : undefined}
              onPress={() =>
                router.push({ pathname: '/setup-sign-in', params: { platform, projectId } })
              }
            />
          ) : offer ? (
            <ConnectOnWeb projectId={projectId} kind={offer} />
          ) : null}
          {offersDisconnect(card, entry) || refused ? (
            <View style={styles.actions}>
              <Button
                variant="danger"
                label={t('integrations.disconnect.button')}
                disabled={offline}
                accessibilityHint={offline ? t('integrations.offlineReason') : undefined}
                onPress={() => disconnect()}
              />
              {offline ? <Text tone="muted">{t('integrations.offlineReason')}</Text> : null}
            </View>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

/** The steps of a signed-in connection that need no new sign-in (M16 S3). */
function Setup({
  entry,
  onOpen,
}: {
  entry: SetupEntry;
  onOpen: (screen: '/setup-choose' | '/setup-webhook') => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.actions}>
      <Button
        variant={entry.kind === 'continue' ? 'primary' : 'secondary'}
        label={t(`integrations.hub.${entry.kind}`)}
        onPress={() => onOpen('/setup-choose')}
      />
      {entry.linkAndKey ? (
        <Button
          label={t('integrations.setup.name.webhook')}
          onPress={() => onOpen('/setup-webhook')}
        />
      ) : null}
    </View>
  );
}

function Note({ card }: { card: HubCard }) {
  const line = noteText(card.note) ?? (card.connectEnabled ? null : reasonText(card.reasonKey));
  return line ? <Text tone="muted">{line}</Text> : null;
}

/** The mockup's facts: Account, Last lead, and what one sign-in covers (Meta, Google). */
function Facts({ card }: { card: HubCard }) {
  const styles = useStyles();
  const covers = card.platform === 'meta' || card.platform === 'google' ? card.platform : null;
  const rows: { key: string; label: string; value: string }[] = [
    ...(card.accountLabel
      ? [{ key: 'account', label: t('integrations.fact.account'), value: card.accountLabel }]
      : []),
    {
      key: 'last',
      label: t('integrations.fact.lastLead'),
      value: card.lastDataAt ? timeAgo(card.lastDataAt) : t('integrations.hub.noDataShort'),
    },
    ...(covers
      ? [
          {
            key: 'covers',
            label: t('integrations.fact.covers'),
            value:
              covers === 'meta'
                ? `${t('integrations.hub.covers.facebook')}, ${t('integrations.hub.covers.instagram')}`
                : `${t('integrations.hub.covers.googleAds')}, ${t('integrations.hub.covers.youtube')}`,
          },
        ]
      : []),
  ];
  return (
    <Card style={styles.facts}>
      {rows.map((r, i) => (
        <View
          key={r.key}
          accessible
          accessibilityLabel={`${r.label}: ${r.value}`}
          style={[styles.fact, i > 0 && styles.line]}
        >
          <Text tone="muted">{r.label}</Text>
          <Text style={styles.value} numberOfLines={2}>
            {r.value}
          </Text>
        </View>
      ))}
    </Card>
  );
}

function Numbers({
  state,
  staff,
  offline,
  onDisconnect,
  onReconnect,
  onDelete,
}: {
  state: ReturnType<typeof useResource<{ numbers: WaNumber[] } | null>>;
  staff: boolean;
  offline: boolean;
  onDisconnect: (n: WaNumber) => void;
  onReconnect: () => void;
  onDelete: (n: WaNumber) => void;
}) {
  const styles = useStyles();
  if (state.status === 'loading') return <LoadingState rows={2} />;
  if (state.status === 'error') return <ErrorState error={state.error} onRetry={state.reload} />;
  const list = state.data?.numbers ?? [];
  if (list.length === 0) {
    return (
      <EmptyState
        icon="inbox"
        title={t('integrations.whatsapp.table.empty')}
        body={t('integrations.whatsapp.table.emptyBody')}
      />
    );
  }
  return (
    <View style={styles.list}>
      {list.map((n) => (
        <Card key={n.id} style={styles.number}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text variant="bodyStrong" numberOfLines={2}>
                {numberName(n)}
              </Text>
              {n.label?.trim() ? <Text tone="muted">{n.phoneE164}</Text> : null}
            </View>
          </View>
          <HealthPill status={n.health} />
          {n.healthReason ? (
            <Text tone="muted">{t(`integrations.whatsapp.healthReason.${n.healthReason}`)}</Text>
          ) : null}
          <Text tone="muted">
            {t('integrations.whatsapp.table.sync')}:{' '}
            {t(`integrations.whatsapp.sync.${n.syncState}`, { pct: n.syncPct })}
          </Text>
          {n.syncState === 'syncing' ? (
            <View
              accessible
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: 100, now: n.syncPct }}
              style={styles.track}
            >
              <View style={[styles.fill, { width: `${n.syncPct}%` }]} />
            </View>
          ) : null}
          <View style={styles.actions}>
            {n.needsReconnect ? (
              <Button label={t('integrations.whatsapp.computer.reconnect')} onPress={onReconnect} />
            ) : null}
            {n.health !== 'not_connected' ? (
              <Button
                label={t('integrations.disconnect.button')}
                disabled={offline}
                onPress={() => onDisconnect(n)}
              />
            ) : null}
            {staff ? (
              <Button
                variant="danger"
                label={t('integrations.whatsapp.delete.button')}
                disabled={offline}
                onPress={() => onDelete(n)}
              />
            ) : null}
          </View>
        </Card>
      ))}
      {offline ? <Text tone="muted">{t('integrations.offlineReason')}</Text> : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    head: { gap: space[3] },
    row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
    flex: { flex: 1, gap: space[1] },
    facts: { paddingVertical: space[2] },
    fact: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: space[3],
      paddingVertical: space[3],
    },
    line: { borderTopWidth: 1, borderTopColor: colors.line },
    value: { flexShrink: 1, flexBasis: '60%' },
    list: { gap: space[3] },
    number: { gap: space[3] },
    actions: { gap: space[2] },
    track: { height: 8, borderRadius: 4, backgroundColor: colors.hover, overflow: 'hidden' },
    fill: { height: 8, borderRadius: 4, backgroundColor: colors.accent },
  }),
);
