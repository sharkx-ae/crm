import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Screen } from '../../components/layout/screen.tsx';
import { SourceTag } from '../../components/leads/source-tag.tsx';
import { StatusLabel } from '../../components/leads/status-label.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Card } from '../../components/ui/card.tsx';
import { Icon, type IconName } from '../../components/ui/icon.tsx';
import { Text } from '../../components/ui/text.tsx';
import type { LeadNote } from '../../contracts/leads.ts';
import { leadStore, useNotesVersion, useStoredLead } from '../../lib/data/lead-store.ts';
import { useResource } from '../../lib/data/use-resource.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { RequireSession } from '../../lib/session/require-session.tsx';
import { useSession } from '../../lib/session/session-context.tsx';
import { colors, MIN_TARGET, space } from '../../theme/theme.ts';

// The lead as a pushed screen (swipe back on iOS, system Back on Android). A client user gets the client allowlist
// (the api decides, not this screen); both see the owner and can change it (R16); staff also get notes and activity.
// Mark lead is the one primary button, pinned to the bottom half.
function LeadScreen() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const router = useRouter();
  const { api } = useSession();
  const offline = useOffline();
  const detail = useResource(`${id}|${projectId}`, () => api.lead(id, projectId));
  const stored = useStoredLead(id);

  useEffect(() => {
    if (detail.status === 'ready') leadStore.set(id, detail.data);
  }, [detail.status, detail.data, id]);

  const data = stored ?? (detail.status === 'ready' ? detail.data : null);

  const footer =
    data && !offline ? (
      <Button
        variant="primary"
        label={data.lead.status === 'new' ? t('leads.detail.mark') : t('leads.detail.changeStatus')}
        onPress={() => router.push({ pathname: '/lead-mark', params: { id, projectId } })}
      />
    ) : data ? (
      <>
        <Text tone="muted" style={styles.center}>
          {t('leads.detail.offlineReason')}
        </Text>
        <Button
          variant="primary"
          label={t('leads.detail.mark')}
          disabled
          onPress={() => undefined}
        />
      </>
    ) : undefined;

  return (
    <Screen edges={['bottom']} footer={footer}>
      {detail.status === 'loading' && !data ? <LoadingState rows={3} /> : null}
      {detail.status === 'error' && !data ? (
        <ErrorState error={detail.error} onRetry={detail.reload} />
      ) : null}
      {data ? <LeadBody data={data} id={id} projectId={projectId} /> : null}
    </Screen>
  );
}

function LeadBody({
  data,
  id,
  projectId,
}: {
  data: NonNullable<ReturnType<typeof useStoredLead>>;
  id: string;
  projectId: string;
}) {
  const lead = data.lead;
  const answers = Object.entries(lead.answers).filter(([, v]) => v.trim() !== '');
  const { mqlDefinition, sqlDefinition } = data.qualification;
  return (
    <>
      <View style={styles.titleBox}>
        <Text variant="section" accessibilityRole="header">
          {lead.name ?? t('leads.detail.unnamed')}
        </Text>
        <View style={styles.meta}>
          <SourceTag source={lead.source} />
          <StatusLabel status={lead.status} />
        </View>
        <Text tone="muted">{t('leads.detail.received', { time: timeAgo(lead.createdAt) })}</Text>
        {lead.status === 'not_qualified' && lead.reason ? (
          <Text tone="muted">{lead.reason}</Text>
        ) : null}
      </View>

      <Card style={styles.card}>
        <Text variant="label" tone="muted">
          {t('leads.detail.contact')}
        </Text>
        {lead.phone ? (
          <ContactRow
            icon="phone"
            text={lead.phoneDisplay ?? lead.phone}
            label={t('leads.detail.call', { phone: lead.phoneDisplay ?? lead.phone })}
            url={`tel:${lead.phone}`}
          />
        ) : null}
        {lead.email ? (
          <ContactRow
            icon="mail"
            text={lead.email}
            label={t('leads.detail.emailTo', { email: lead.email })}
            url={`mailto:${lead.email}`}
          />
        ) : null}
        {!lead.phone && !lead.email ? (
          <Text tone="muted">{t('leads.detail.noContact')}</Text>
        ) : null}
      </Card>

      {answers.length > 0 || lead.campaign ? (
        <Card style={styles.card}>
          {answers.length > 0 ? (
            <Text variant="label" tone="muted">
              {t('leads.detail.answers')}
            </Text>
          ) : null}
          {answers.map(([k, v]) => (
            <View key={k} style={styles.answer}>
              <Text variant="label" tone="muted" numberOfLines={1}>
                {k}
              </Text>
              <Text>{v}</Text>
            </View>
          ))}
          {lead.campaign ? (
            <View style={styles.answer}>
              <Text variant="label" tone="muted">
                {t('leads.detail.campaign')}
              </Text>
              <Text>{lead.campaign}</Text>
            </View>
          ) : null}
        </Card>
      ) : null}

      {mqlDefinition || sqlDefinition ? (
        <Card style={styles.card}>
          <Text variant="label" tone="muted">
            {t('leads.detail.meaning')}
          </Text>
          {mqlDefinition ? (
            <Text>
              <Text variant="bodyStrong">{t('leads.detail.mqlMeans')}: </Text>
              {mqlDefinition}
            </Text>
          ) : null}
          {sqlDefinition ? (
            <Text>
              <Text variant="bodyStrong">{t('leads.detail.sqlMeans')}: </Text>
              {sqlDefinition}
            </Text>
          ) : null}
        </Card>
      ) : null}

      <OwnerCard ownerName={lead.ownerName} id={id} projectId={projectId} />
      {data.view === 'staff' ? <StaffPart data={data} id={id} projectId={projectId} /> : null}
    </>
  );
}

// The owner, for staff and for the client's own users (R16, M10 S7). Tapping it opens the assign sheet.
function OwnerCard({
  ownerName,
  id,
  projectId,
}: {
  ownerName: string | null;
  id: string;
  projectId: string;
}) {
  const router = useRouter();
  const owner = ownerName ?? t('leads.unassigned');
  return (
    <Card style={styles.card}>
      <Text variant="label" tone="muted">
        {t('leads.detail.owner')}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('leads.detail.owner')}: ${owner}`}
        onPress={() => router.push({ pathname: '/lead-assign', params: { id, projectId } })}
        style={styles.ownerRow}
      >
        <Text style={styles.flex}>{owner}</Text>
        <Icon name="forward" size={20} color={colors.inkMuted} />
      </Pressable>
    </Card>
  );
}

function StaffPart({
  data,
  id,
  projectId,
}: {
  data: Extract<NonNullable<ReturnType<typeof useStoredLead>>, { view: 'staff' }>;
  id: string;
  projectId: string;
}) {
  const router = useRouter();
  const { api } = useSession();
  const noteVersion = useNotesVersion();
  const notes = useResource(`${id}|${projectId}|${noteVersion}`, () => api.notes(id, projectId));
  return (
    <>
      <Card style={styles.card}>
        <Text variant="label" tone="muted">
          {t('leads.detail.notes')}
        </Text>
        {notes.status === 'ready' && notes.data.notes.length === 0 ? (
          <Text tone="muted">{t('leads.detail.noNotes')}</Text>
        ) : null}
        {notes.status === 'ready'
          ? notes.data.notes.map((n: LeadNote) => (
              <View key={n.id} style={styles.answer}>
                <Text>{n.text}</Text>
                <Text variant="label" tone="muted" numberOfLines={1}>
                  {[n.authorName, timeAgo(n.createdAt)].filter(Boolean).join(' · ')}
                </Text>
              </View>
            ))
          : null}
        <Button
          label={t('leads.detail.addNote')}
          onPress={() => router.push({ pathname: '/lead-note', params: { id, projectId } })}
        />
      </Card>

      {data.timeline.length > 0 ? (
        <Card style={styles.card}>
          <Text variant="label" tone="muted">
            {t('leads.detail.activity')}
          </Text>
          {data.timeline.slice(0, 8).map((e) => (
            <View key={e.id} style={styles.answer}>
              <Text>{humanize(e.kind)}</Text>
              <Text variant="label" tone="muted" numberOfLines={1}>
                {[e.actorName, timeAgo(e.at)].filter(Boolean).join(' · ')}
              </Text>
            </View>
          ))}
        </Card>
      ) : null}
    </>
  );
}

const humanize = (kind: string) => {
  const s = kind.replace(/[._]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function ContactRow({
  icon,
  text,
  label,
  url,
}: {
  icon: IconName;
  text: string;
  label: string;
  url: string;
}) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => void Linking.openURL(url)}
      style={styles.contact}
    >
      <Icon name={icon} size={22} />
      <Text numberOfLines={1} style={styles.flex}>
        {text}
      </Text>
    </Pressable>
  );
}

export default function LeadDetail() {
  return (
    <RequireSession>
      <LeadScreen />
    </RequireSession>
  );
}

const styles = StyleSheet.create({
  titleBox: { gap: space[2] },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space[3], flexWrap: 'wrap' },
  card: { gap: space[2] },
  answer: { gap: space[1] },
  contact: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: MIN_TARGET },
  ownerRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: MIN_TARGET },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
});
