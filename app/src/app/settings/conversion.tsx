import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { EventLog } from '../../components/conversion/event-log.tsx';
import { MappingCard } from '../../components/conversion/mapping-card.tsx';
import { ProjectBody } from '../../components/layout/project-body.tsx';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { Notice } from '../../components/states/notice.tsx';
import { OfflineBanner } from '../../components/states/offline-banner.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Chip } from '../../components/ui/chip.tsx';
import { Segmented } from '../../components/ui/segmented.tsx';
import { Text } from '../../components/ui/text.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError } from '../../lib/api/error.ts';
import { saveErrorMessage } from '../../lib/api/error-message.ts';
import { logKey, STATE_FILTERS, type StateFilter } from '../../lib/conversion/log.ts';
import { savedToast, shownDraft } from '../../lib/conversion/mapping.ts';
import { useMappings } from '../../lib/conversion/use-mappings.ts';
import { t } from '../../lib/i18n/index.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';
import { useLeaveGuard } from '../../lib/nav/use-leave-guard.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { space } from '../../theme/theme.ts';

type Part = 'what' | 'log';

// Settings, Conversion feedback (M17 S3): what each lead status sends to Meta and Google, and the log of what was sent.
// The mapping's values live here, not in its part, so switching to the log and back loses nothing and leaving still asks.
function Conversion({ projectId, timeZone }: { projectId: string; timeZone: string }) {
  const router = useRouter();
  const toast = useToast();
  const offline = useOffline();
  const [part, setPart] = useState<Part>('what');
  const [filter, setFilter] = useState<StateFilter>('all');
  const [notice, setNotice] = useState<string | null>(null);
  const mapping = useMappings(projectId);
  const leave = useLeaveGuard(mapping.dirty);
  const { resource } = mapping;

  const save = async () => {
    setNotice(null);
    const outcome = await mapping.save();
    if (outcome === null) return;
    if (outcome === 'invalid') {
      setPart('what');
      setNotice(t('conversion.mapping.invalid'));
      return;
    }
    const told = savedToast(outcome);
    if (told) toast(t(told.key), told.kind);
    if (outcome.kind !== 'failed') return;
    const message = [
      t('conversion.mapping.failed', {
        status: t(`conversion.status.${outcome.status}`),
        reason: saveErrorMessage(outcome.error, t('conversion.mapping.again')),
      }),
      outcome.before > 0 ? t('conversion.mapping.othersSaved') : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (!mapping.stillOpen()) return Alert.alert(t('conversion.title'), message);
    if (outcome.error instanceof ApiError && outcome.error.status === 404) {
      toast(message, 'error');
      leave();
      router.back();
      return;
    }
    setNotice(message);
  };

  const header = (
    // The log scrolls its own list, so the screen adds no side padding there and the header brings its own.
    <View style={[styles.header, part === 'log' && styles.headerSides]}>
      <Segmented
        segments={[
          { id: 'what', label: t('conversion.parts.what') },
          { id: 'log', label: t('conversion.parts.log') },
        ]}
        value={part}
        onChange={setPart}
      />
      {part === 'log' ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityLabel={t('conversion.filterLabel')}
          contentContainerStyle={styles.chips}
        >
          {STATE_FILTERS.map((s) => (
            <Chip
              key={s}
              label={t(`conversion.filter.${s}`)}
              selected={s === filter}
              onPress={() => setFilter(s)}
            />
          ))}
        </ScrollView>
      ) : null}
      <OfflineBanner />
    </View>
  );

  const footer =
    mapping.dirty || notice ? (
      <>
        {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
        {notice ? <Notice icon="alert" text={notice} /> : null}
        {mapping.dirty ? (
          <>
            <Text tone="muted">{t('common.unsaved')}</Text>
            <Button
              label={t('common.discard')}
              disabled={mapping.busy}
              onPress={() => {
                mapping.discard();
                setNotice(null);
              }}
            />
            <Button
              variant="primary"
              label={t(mapping.busy ? 'common.saving' : 'common.saveChanges')}
              loading={mapping.busy}
              disabled={offline}
              onPress={() => void save()}
            />
          </>
        ) : null}
      </>
    ) : undefined;

  return (
    <Screen
      edges={['bottom']}
      header={header}
      footer={footer}
      scroll={part === 'what'}
      padded={part === 'what'}
    >
      {part === 'log' ? (
        <EventLog
          key={logKey(projectId, filter)}
          projectId={projectId}
          timeZone={timeZone}
          filter={filter}
        />
      ) : resource.status === 'loading' ? (
        <LoadingState rows={3} />
      ) : resource.status === 'error' ? (
        <ErrorState error={resource.error} onRetry={resource.reload} />
      ) : (
        <>
          <Text tone="muted">{t('conversion.mapping.help')}</Text>
          {mapping.rows.map((row) => (
            <MappingCard
              key={row.status}
              status={row.status}
              draft={shownDraft(row, mapping.edits)}
              problem={mapping.problems[row.status]}
              disabled={mapping.busy}
              onChange={(patch) => {
                setNotice(null);
                mapping.edit(row, patch);
              }}
            />
          ))}
          <Text tone="muted">{t('conversion.mapping.hint')}</Text>
        </>
      )}
    </Screen>
  );
}

export default function ConversionRoute() {
  return (
    <RequireRoute path="/settings/conversion">
      <Stack.Screen
        options={{ headerTitle: () => <ProjectTitle title={t('conversion.title')} /> }}
      />
      <ProjectBody>
        {({ projectId, timeZone }) => (
          <Conversion key={projectId} projectId={projectId} timeZone={timeZone} />
        )}
      </ProjectBody>
    </RequireRoute>
  );
}

const styles = StyleSheet.create({
  header: { gap: space[3] },
  headerSides: { paddingHorizontal: space[4] },
  chips: { flexDirection: 'row', gap: space[2], paddingVertical: space[1] },
});
