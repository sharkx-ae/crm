import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ProfileLead } from '../../components/contacts/profile-lead.tsx';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { PersonBlock } from '../../components/leads/person-block.tsx';
import { SourceMark } from '../../components/leads/source-mark.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { OfflineBanner } from '../../components/states/offline-banner.tsx';
import { Card } from '../../components/ui/card.tsx';
import { Icon } from '../../components/ui/icon.tsx';
import { Text } from '../../components/ui/text.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import type { ContactProfile } from '../../contracts/contacts.ts';
import { ApiError } from '../../lib/api/error.ts';
import { personGone } from '../../lib/contacts/gone.ts';
import {
  contactName,
  isolated,
  type ProfilePerson,
  peopleOf,
  profileAfterDelete,
} from '../../lib/contacts/view.ts';
import {
  contactStore,
  useContactVersion,
  useDeletedContact,
} from '../../lib/data/contact-store.ts';
import { useLeadVersion, useNotesVersion } from '../../lib/data/lead-store.ts';
import { useResource } from '../../lib/data/use-resource.ts';
import { t } from '../../lib/i18n/index.ts';
import { appointmentLabel } from '../../lib/leads/appointment.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';
import { useProject } from '../../lib/session/project-context.tsx';
import { useSession } from '../../lib/session/session-context.tsx';
import { MIN_TARGET, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';

// The contact profile (M15 S3): a person, or for a company everyone in it, with their leads, chats, internal notes and
// status changes. Read only, apart from deleting one person (S4).
function ProfileScreen() {
  const params = useLocalSearchParams<{ id: string; projectId: string }>();
  const { projectId } = params;
  const router = useRouter();
  const toast = useToast();
  const { api } = useSession();
  // A company is opened by one person's id. When that person is deleted, a colleague's id takes its place.
  const [id, setId] = useState(params.id);
  const profile = useResource(`${id}|${projectId}`, () => api.contact(id, projectId));
  // The header names the open client project. When that became another one meanwhile (a tapped notification), this person
  // is not shown under its name: back to that client project's own list.
  const project = useProject();
  const open = project.status === 'ready' ? project.project?.id : undefined;
  const elsewhere = open !== undefined && open !== projectId;
  useFocusEffect(
    useCallback(() => {
      if (elsewhere) router.dismissTo('/contacts');
    }, [elsewhere, router]),
  );
  const data = profile.status === 'ready' && !elsewhere ? profile.data : null;

  // Also a note written on a lead that was opened from here: it stands in Internal notes.
  const version = `${useContactVersion()}|${useLeadVersion()}|${useNotesVersion()}`;
  const deleted = useDeletedContact();
  const seen = useRef(version);
  useFocusEffect(
    useCallback(() => {
      if (seen.current === version || elsewhere) return;
      seen.current = version;
      const next = data && deleted ? profileAfterDelete(peopleOf(data), id, deleted) : id;
      if (next === null) return router.dismissTo('/contacts'); // no one remains (the sheet was closed while deleting)
      if (next !== id) setId(next);
      else void profile.refresh();
    }, [version, elsewhere, deleted, data, id, profile.refresh, router]),
  );

  // Gone (deleted elsewhere, or a link to another client project's contact): back to the list, which asks again.
  const gone = profile.status === 'error' && isNotFound(profile.error) && !elsewhere;
  useEffect(() => {
    if (!gone) return;
    toast(t('contacts.toast.gone'), 'error');
    personGone(id);
    router.dismissTo('/contacts');
  }, [gone, id, toast, router]);

  const [refreshing, setRefreshing] = useState(false);
  const pull = async () => {
    setRefreshing(true);
    await profile.refresh();
    setRefreshing(false);
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <ProjectTitle title={data?.company?.domain ?? t('contacts.profile.title')} />
          ),
        }}
      />
      <OfflineBanner />
      <Screen edges={['bottom']} onRefresh={() => void pull()} refreshing={refreshing}>
        {profile.status === 'loading' || gone || elsewhere ? <LoadingState rows={3} /> : null}
        {profile.status === 'error' && !gone && !elsewhere ? (
          <ErrorState error={profile.error} onRetry={profile.reload} />
        ) : null}
        {data ? <ProfileBody profile={data} projectId={projectId} /> : null}
      </Screen>
    </>
  );
}

const isNotFound = (e: unknown) => e instanceof ApiError && e.code === 'NOT_FOUND';

function ProfileBody({ profile, projectId }: { profile: ContactProfile; projectId: string }) {
  const styles = useStyles();
  const project = useProject();
  const timeZone =
    (project.status === 'ready'
      ? project.options.find((o) => o.id === projectId)?.timezone
      : null) ?? 'UTC';
  const people = peopleOf(profile);
  const only = profile.company ? undefined : people[0];
  return (
    <>
      {profile.company ? (
        <Section title={t('contacts.profile.people', { n: people.length })}>
          {people.map((person) => (
            <PersonCard key={person.id} person={person} people={people} projectId={projectId}>
              <Leads person={person} projectId={projectId} timeZone={timeZone} />
            </PersonCard>
          ))}
        </Section>
      ) : null}
      {only ? (
        <>
          <PersonCard person={only} people={people} projectId={projectId} />
          <Section title={t('contacts.profile.leads', { n: only.leads.length })}>
            {only.leads.length > 0 ? (
              <Card style={styles.card}>
                <Leads person={only} projectId={projectId} timeZone={timeZone} />
              </Card>
            ) : null}
          </Section>
        </>
      ) : null}

      <Section title={t('contacts.profile.chats')}>
        <Card style={styles.card}>
          {profile.chats.length === 0 ? (
            <Text tone="muted">{t('contacts.profile.noChats')}</Text>
          ) : null}
          {profile.chats.map((chat, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the api sends no chat id, and this list is never reordered
            <View key={i} style={styles.chat}>
              <SourceMark source="whatsapp" />
              <Text style={styles.flex}>
                {t('contacts.profile.messages', {
                  n: chat.messages,
                  number:
                    chat.numberLabel ?? chat.phoneDisplay ?? t('contacts.profile.unknownNumber'),
                })}
              </Text>
            </View>
          ))}
        </Card>
      </Section>

      <Section title={t('contacts.profile.notes')}>
        <Card style={styles.entries}>
          {profile.notes.length === 0 ? (
            <Text tone="muted">{t('contacts.profile.noNotes')}</Text>
          ) : null}
          {profile.notes.map((note) => (
            <Entry
              key={note.id}
              text={note.text}
              meta={[
                isolated(note.authorName ?? t('contacts.profile.someone')),
                appointmentLabel(note.createdAt, timeZone),
              ]}
            />
          ))}
        </Card>
      </Section>

      <Section title={t('contacts.profile.statusChanges')}>
        <Card style={styles.entries}>
          {profile.statusChanges.length === 0 ? (
            <Text tone="muted">{t('contacts.profile.noMarks')}</Text>
          ) : null}
          {profile.statusChanges.map((mark) => {
            const to = t(`leads.status.${mark.to}`);
            const name = mark.byName ?? t('contacts.profile.someone');
            return (
              <Entry
                key={`${mark.leadId}-${mark.at}`}
                text={
                  mark.reason
                    ? t('contacts.profile.markReason', { to, reason: mark.reason, name })
                    : t('contacts.profile.mark', { to, name })
                }
                meta={[appointmentLabel(mark.at, timeZone)]}
              />
            );
          })}
        </Card>
      </Section>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text variant="label" tone="muted" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

const Entry = ({ text, meta }: { text: string; meta: (string | null)[] }) => (
  <View>
    <Text>{text}</Text>
    <Text tone="muted">{meta.filter(Boolean).join(' · ')}</Text>
  </View>
);

/** Who the person is, how to reach them, and Delete at the end of the block. */
function PersonCard({
  person,
  people,
  projectId,
  children,
}: {
  person: ProfilePerson;
  people: ProfilePerson[];
  projectId: string;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const router = useRouter();
  const name = contactName(person);
  return (
    <Card style={styles.card}>
      <PersonBlock
        seed={person.id}
        title={name}
        name={person.name}
        phone={person.phone}
        phoneLabel={person.phoneDisplay}
        email={person.email}
        trailing={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('contacts.profile.deletePerson', { name })}
            onPress={() => {
              contactStore.askDelete({
                id: person.id,
                projectId,
                name,
                people: people.map((p) => ({ id: p.id })),
              });
              router.push('/contact-delete');
            }}
            style={styles.delete}
          >
            <Icon name="trash" size={22} />
          </Pressable>
        }
      />
      {children}
    </Card>
  );
}

function Leads({
  person,
  projectId,
  timeZone,
}: {
  person: ProfilePerson;
  projectId: string;
  timeZone: string;
}) {
  const router = useRouter();
  return (
    <>
      {person.leads.map((lead) => (
        <ProfileLead
          key={lead.id}
          lead={lead}
          timeZone={timeZone}
          onPress={() =>
            router.push({ pathname: '/lead/[id]', params: { id: lead.id, projectId } })
          }
        />
      ))}
      {person.older > 0 ? (
        <Text tone="muted">
          {t(person.older === 1 ? 'contacts.profile.olderOne' : 'contacts.profile.olderMany', {
            n: person.older,
          })}
        </Text>
      ) : null}
    </>
  );
}

export default function Contact() {
  return (
    <RequireRoute path="/contacts">
      <ProfileScreen />
    </RequireRoute>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    section: { gap: space[2] },
    card: { gap: space[2] },
    entries: { gap: space[3] },
    chat: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
    flex: { flex: 1 },
    delete: {
      width: MIN_TARGET,
      height: MIN_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: MIN_TARGET / 2,
      backgroundColor: colors.panel,
    },
  }),
);
