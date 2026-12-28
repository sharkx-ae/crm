import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SelectField } from '../components/audit/select-field.tsx';
import { SheetContent } from '../components/layout/sheet.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { TextLink } from '../components/ui/text-link.tsx';
import { knownAuditActions } from '../contracts/audit.ts';
import { auditZone, isDay } from '../lib/audit/days.ts';
import { actionText, peopleList, withCurrent } from '../lib/audit/present.ts';
import { type AuditFilters, auditStore } from '../lib/data/audit-store.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { t } from '../lib/i18n/index.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { cleanDay } from '../lib/reports/query.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useMe, useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

// The filters of the audit log (M19 S3): person, action, client project, from and to. Nothing changes until "Show
// results". There is no date picker in the app (it would be a new package), so a day is typed, as in Reports.
function FiltersSheet() {
  const router = useRouter();
  const { api } = useSession();
  const me = useMe();
  const project = useProject();
  const [draft, setDraft] = useState<AuditFilters>(() => auditStore.get() ?? {});
  const [from, setFrom] = useState(draft.from ?? '');
  const [to, setTo] = useState(draft.to ?? '');
  const [badDay, setBadDay] = useState(false);
  const projects = project.status === 'ready' ? project.options : [];
  const set = (patch: AuditFilters) => setDraft((d) => ({ ...d, ...patch }));

  // The managers, and the client users of the chosen client project. An older answer for another project is dropped.
  const people = useResource(draft.projectId ?? '', async () => {
    const [managers, clients] = await Promise.all([
      api.auditPeople({ kind: 'manager' }),
      draft.projectId
        ? api.auditPeople({ kind: 'client', projectId: draft.projectId })
        : Promise.resolve({ users: [] }),
    ]);
    return peopleList([{ id: me.userId, name: me.name }], managers.users, clients.users);
  });
  const listed = people.status === 'ready' ? people.data : [{ id: me.userId, name: me.name }];
  const users = withCurrent(
    [
      { value: '', label: t('audit.allUsers') },
      ...listed.map((p) => ({ value: p.id, label: p.name })),
    ],
    draft.userId,
    t('audit.selectedUser'),
  );

  const apply = () => {
    const [a, b] = [cleanDay(from), cleanDay(to)];
    if ((a && !isDay(a)) || (b && !isDay(b))) return setBadDay(true);
    const next: AuditFilters = {
      userId: draft.userId || undefined,
      action: draft.action || undefined,
      projectId: draft.projectId || undefined,
      from: a || undefined,
      to: b || undefined,
    };
    auditStore.set(Object.values(next).some(Boolean) ? next : null);
    router.back();
  };

  return (
    <SheetContent
      title={t('audit.filters')}
      action={
        <TextLink
          label={t('audit.clear')}
          onPress={() => {
            auditStore.set(null);
            router.back();
          }}
        />
      }
      footer={<Button variant="primary" label={t('audit.show')} onPress={apply} />}
    >
      <SelectField
        label={t('audit.user')}
        value={draft.userId ?? ''}
        options={users}
        onChange={(userId) => set({ userId })}
      />
      {people.status === 'loading' ? <LoadingState rows={1} /> : null}
      {people.status === 'error' ? (
        <>
          <Notice icon="alert" text={t('audit.peopleFailed')} />
          <Button label={t('common.retry')} onPress={people.reload} />
        </>
      ) : null}
      <SelectField
        label={t('audit.action')}
        value={draft.action ?? ''}
        options={[
          { value: '', label: t('audit.allActions') },
          ...knownAuditActions.map((a) => ({ value: a, label: actionText(a) })),
        ]}
        onChange={(action) => set({ action })}
      />
      <SelectField
        label={t('audit.client')}
        value={draft.projectId ?? ''}
        options={withCurrent(
          [
            { value: '', label: t('audit.allClients') },
            ...projects.map((p) => ({ value: p.id, label: p.name })),
          ],
          draft.projectId,
          t('audit.selectedClient'),
        )}
        onChange={(projectId) => set({ projectId })}
      />
      <View style={styles.days}>
        <View style={styles.day}>
          <TextField
            label={t('audit.from')}
            value={from}
            onChangeText={(v) => {
              setFrom(v);
              setBadDay(false);
            }}
            placeholder="2026-12-20"
            keyboardType="numbers-and-punctuation"
            autoCorrect={false}
            maxLength={10}
          />
        </View>
        <View style={styles.day}>
          <TextField
            label={t('audit.to')}
            value={to}
            onChangeText={(v) => {
              setTo(v);
              setBadDay(false);
            }}
            placeholder="2026-12-26"
            keyboardType="numbers-and-punctuation"
            autoCorrect={false}
            maxLength={10}
          />
        </View>
      </View>
      <Text tone="muted">{t('audit.dayHint')}</Text>
      <Text tone="muted">{t('audit.times', { zone: auditZone(draft.projectId, projects) })}</Text>
      {badDay ? <Notice icon="alert" text={t('audit.badDay')} /> : null}
    </SheetContent>
  );
}

export default function AuditFiltersRoute() {
  return (
    <RequireRoute path="/audit">
      <FiltersSheet />
    </RequireRoute>
  );
}

const styles = StyleSheet.create({
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  day: { flexGrow: 1, minWidth: 140 },
});
