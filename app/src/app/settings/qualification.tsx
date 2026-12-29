import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { Fresh } from '../../components/settings/fresh.tsx';
import { KeptProject } from '../../components/settings/kept-project.tsx';
import { SaveBar } from '../../components/settings/save-bar.tsx';
import { useSettingSave } from '../../components/settings/use-setting-save.ts';
import { OfflineNotice } from '../../components/states/offline-banner.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Hairline } from '../../components/ui/hairline.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { ListCard } from '../../components/ui/list-row.tsx';
import { Text } from '../../components/ui/text.tsx';
import { TextField } from '../../components/ui/text-field.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import {
  QUALIFICATION_DEFINITION_MAX_LENGTH,
  QUALIFICATION_REASON_MAX_LENGTH,
  QUALIFICATION_REASONS_MAX,
  type QualificationSettings,
} from '../../contracts/qualification.ts';
import { leadStore } from '../../lib/data/lead-store.ts';
import { t } from '../../lib/i18n/index.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';
import { useLeaveGuard } from '../../lib/nav/use-leave-guard.ts';
import { useStillOpen } from '../../lib/nav/use-still-open.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import {
  addReason,
  nearLimit,
  qualificationChanged,
  qualificationRequest,
  removeReason,
} from '../../lib/settings/qualification.ts';
import { layout, space } from '../../theme/theme.ts';

// Lead qualification (M17 S2): what MQL and SQL mean and the reasons for Not qualified, saved together.
function Qualification({ projectId }: { projectId: string }) {
  const { api } = useSession();
  return (
    <Fresh id={projectId} load={() => api.qualification(projectId)}>
      {(data) => <QualificationForm projectId={projectId} initial={data} />}
    </Fresh>
  );
}

function QualificationForm({
  projectId,
  initial,
}: {
  projectId: string;
  initial: QualificationSettings;
}) {
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const [saved, setSaved] = useState(initial);
  const [form, setForm] = useState(initial);
  const [draft, setDraft] = useState('');
  const dirty = qualificationChanged(form, saved);
  // A reason typed but not added yet is also lost by leaving.
  const leave = useLeaveGuard(dirty || draft.trim() !== '');
  const { busy, notice, save } = useSettingSave(t('qualification.title'), dirty, () => {
    leave();
    router.back();
  });
  const request = qualificationRequest(projectId, form);

  const add = () => {
    const out = addReason(form.reasons, draft);
    if ('reasons' in out) {
      setForm({ ...form, reasons: out.reasons });
      setDraft('');
    } else if (out.refused === 'taken') toast(t('qualification.taken'), 'error');
    else if (out.refused === 'cap')
      toast(t('qualification.cap', { max: QUALIFICATION_REASONS_MAX }), 'error');
  };
  const remove = (name: string) => {
    const reasons = removeReason(form.reasons, name);
    if (reasons) setForm({ ...form, reasons });
    else toast(t('qualification.lastReason'), 'error');
  };
  const submit = () => {
    if (!request) return;
    void save(async () => {
      const next = await api.saveQualification(request);
      // The Mark lead sheet must show the new words: it loads a lead again when none is held.
      leadStore.clear();
      toast(t('qualification.saved'));
      if (!stillOpen()) return;
      setSaved(next);
      setForm(next);
    });
  };

  const definition = (key: 'mql' | 'sql', field: 'mqlDefinition' | 'sqlDefinition') => (
    <View style={styles.tight}>
      <TextField
        label={t(`qualification.${key}`)}
        value={form[field]}
        onChangeText={(v) => setForm((f) => ({ ...f, [field]: v }))}
        editable={!busy}
        multiline
        maxLength={QUALIFICATION_DEFINITION_MAX_LENGTH}
      />
      <Text tone="muted">
        {nearLimit(form[field], QUALIFICATION_DEFINITION_MAX_LENGTH)
          ? t('qualification.counter', {
              n: form[field].length,
              max: QUALIFICATION_DEFINITION_MAX_LENGTH,
            })
          : t('qualification.definitionHint', { max: QUALIFICATION_DEFINITION_MAX_LENGTH })}
      </Text>
    </View>
  );

  return (
    <Screen
      edges={['bottom']}
      header={offline ? <OfflineNotice /> : undefined}
      footer={
        dirty ? (
          <SaveBar
            dirty={dirty}
            busy={busy}
            notice={notice}
            invalid={!request}
            onSave={submit}
            onDiscard={() => {
              setForm(saved);
              setDraft('');
            }}
          />
        ) : undefined
      }
    >
      <Text tone="muted">{t('qualification.help')}</Text>
      {definition('mql', 'mqlDefinition')}
      {definition('sql', 'sqlDefinition')}
      <View style={styles.tight}>
        <View style={styles.head}>
          <Text variant="section" style={styles.flex}>
            {t('qualification.reasonsTitle')}
          </Text>
          <Text tone="muted">
            {t('qualification.count', { n: form.reasons.length, max: QUALIFICATION_REASONS_MAX })}
          </Text>
        </View>
        <Text tone="muted">{t('qualification.reasonsHelp')}</Text>
      </View>
      <ListCard>
        {form.reasons.map((reason, i) => (
          <View key={reason} style={styles.reason}>
            {i > 0 ? <Hairline start={layout.card} /> : null}
            <Text style={styles.flex}>{reason}</Text>
            <IconButton
              icon="close"
              label={t('qualification.remove', { name: reason })}
              disabled={busy}
              onPress={() => remove(reason)}
            />
          </View>
        ))}
      </ListCard>
      <View style={styles.addRow}>
        <View style={styles.field}>
          <TextField
            label={t('qualification.reasonName')}
            value={draft}
            onChangeText={setDraft}
            editable={!busy}
            maxLength={QUALIFICATION_REASON_MAX_LENGTH}
            returnKeyType="done"
            onSubmitEditing={add}
          />
        </View>
        {/* A button of its own width aligns itself to the top: this box sets it level with the field, not the label. */}
        <View style={styles.add}>
          <Button
            label={t('qualification.add')}
            fullWidth={false}
            disabled={busy || !draft.trim()}
            onPress={add}
          />
        </View>
      </View>
    </Screen>
  );
}

export default function QualificationRoute() {
  return (
    <RequireRoute path="/settings/qualification">
      <Stack.Screen
        options={{ headerTitle: () => <ProjectTitle title={t('qualification.title')} /> }}
      />
      <KeptProject>{(projectId) => <Qualification projectId={projectId} />}</KeptProject>
    </RequireRoute>
  );
}

const styles = StyleSheet.create({
  tight: { gap: layout.line },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: layout.icon },
  flex: { flex: 1 },
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingStart: layout.card,
    paddingEnd: space[1],
    paddingVertical: space[1],
  },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: space[2] },
  field: { flexGrow: 1, flexBasis: 180 },
  add: { paddingBottom: 3 }, // the field's focus ring under its box
});
