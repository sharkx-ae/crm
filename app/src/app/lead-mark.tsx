import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { statusColor } from '../components/leads/status-label.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Chip } from '../components/ui/chip.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { leadStore, useStoredLead } from '../lib/data/lead-store.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { t } from '../lib/i18n/index.ts';
import { alertGone } from '../lib/nav/alert-gone.ts';
import { saveThen } from '../lib/nav/save-then.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

type Choice = 'mql' | 'sql' | 'not_qualified';
const DOT = { width: 12, height: 12, borderRadius: 6 } as const;

// Marking is a bottom sheet with three large choices (M0d). "Not qualified" asks for the reason in the same sheet,
// from the client project's own list. The api checks it again; the phone only makes it hard to get wrong.
function MarkSheet() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const router = useRouter();
  const stillOpen = useStillOpen();
  const { api } = useSession();
  const toast = useToast();
  const stored = useStoredLead(id);
  // Opened from a chat, the lead was never loaded: the sheet loads it itself (M10 S1).
  const loaded = useResource(`mark|${id}|${projectId}`, () =>
    stored ? Promise.resolve(stored) : api.lead(id, projectId),
  );
  useEffect(() => {
    if (!stored && loaded.status === 'ready') leadStore.set(id, loaded.data);
  }, [stored, loaded.status, loaded.data, id]);
  const lead = stored ?? (loaded.status === 'ready' ? loaded.data : undefined);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!lead) {
    return (
      <SheetContent title={t('leads.mark.title')}>
        {loaded.status === 'error' ? (
          <ErrorState error={loaded.error} onRetry={loaded.reload} />
        ) : (
          <LoadingState rows={3} />
        )}
      </SheetContent>
    );
  }
  const reasons = lead.qualification.reasons;
  const ready = choice !== null && (choice !== 'not_qualified' || reason !== null);

  const save = async () => {
    if (!choice || !ready) return;
    setBusy(true);
    setError(null);
    await saveThen({
      save: async () => {
        const res = await api.markLead(id, {
          projectId,
          to: choice,
          ...(choice === 'not_qualified' && reason ? { reason } : {}),
        });
        leadStore.patch(id, res.lead);
        toast(t('leads.mark.saved', { status: t(`leads.status.${choice}`) }));
      },
      stillOpen,
      leave: () => router.back(),
      failed: t('leads.mark.failed'),
      inSheet: setError,
      gone: alertGone(t('states.error.title')),
      end: () => setBusy(false),
    });
  };

  const pick = (c: Choice) => {
    setChoice(c);
    if (c !== 'not_qualified') setReason(null);
  };

  return (
    <SheetContent
      title={t('leads.mark.title')}
      footer={
        <Button
          variant="primary"
          label={
            busy
              ? t('leads.mark.saving')
              : choice === 'not_qualified'
                ? t('leads.mark.confirmNotQualified')
                : t('leads.mark.save')
          }
          loading={busy}
          disabled={!ready}
          onPress={save}
        />
      }
    >
      <OptionRow
        title={t('leads.mark.mql')}
        hint={t('leads.mark.mqlHint')}
        selected={choice === 'mql'}
        onPress={() => pick('mql')}
        leading={<View style={[DOT, { backgroundColor: statusColor.mql }]} />}
      />
      <OptionRow
        title={t('leads.mark.sql')}
        hint={t('leads.mark.sqlHint')}
        selected={choice === 'sql'}
        onPress={() => pick('sql')}
        leading={<View style={[DOT, { backgroundColor: statusColor.sql }]} />}
      />
      <OptionRow
        title={t('leads.mark.notQualified')}
        hint={choice === 'not_qualified' ? undefined : t('leads.mark.notQualifiedHint')}
        selected={choice === 'not_qualified'}
        onPress={() => pick('not_qualified')}
        leading={<View style={[DOT, { backgroundColor: statusColor.not_qualified }]} />}
      />
      {choice === 'not_qualified' ? (
        <View style={styles.reasons}>
          <Text variant="label" tone="muted">
            {t('leads.mark.reason')}
          </Text>
          <View style={styles.wrap}>
            {reasons.map((r) => (
              <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} />
            ))}
          </View>
        </View>
      ) : null}
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

export default function LeadMark() {
  return (
    <RequireSession>
      <MarkSheet />
    </RequireSession>
  );
}

const styles = StyleSheet.create({
  reasons: { gap: space[2] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
