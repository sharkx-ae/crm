import { Stack, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ProjectGate } from '../components/integrations/project-gate.tsx';
import { ProjectTitle } from '../components/layout/project-title.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { Notice } from '../components/states/notice.tsx';
import { OfflineNotice } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { Card } from '../components/ui/card.tsx';
import { KpiTile } from '../components/ui/kpi-tile.tsx';
import { Text } from '../components/ui/text.tsx';
import type { CsvImportResponse, CsvStageResponse } from '../contracts/csv.ts';
import { useAnnounce } from '../lib/a11y/use-announce.ts';
import { integrationsStore } from '../lib/data/integrations-store.ts';
import { leadStore } from '../lib/data/lead-store.ts';
import { t } from '../lib/i18n/index.ts';
import { columnRows, targetLabel } from '../lib/import/columns.ts';
import { pickLeadFile, readFile, removeFile } from '../lib/import/file.ts';
import {
  FileUnreadable,
  type Problem,
  stageProblem,
  startProblemText,
} from '../lib/import/problems.ts';
import { resultTiles, skippedNotListed } from '../lib/import/result.ts';
import {
  noAnswer,
  type PickedFile,
  stageFile,
  startConfirmed,
  startOnce,
  watchImport,
} from '../lib/import/run.ts';
import { kpiColumns } from '../lib/layout/size-class.ts';
import { useSizeClass } from '../lib/layout/use-size-class.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useOffline } from '../lib/net/use-offline.ts';
import { count } from '../lib/reports/numbers.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

type Phase =
  | { name: 'choose'; problem?: Problem }
  | { name: 'checking' }
  | { name: 'ready'; stage: CsvStageResponse; note?: string }
  | { name: 'starting'; stage: CsvStageResponse; lost: boolean }
  | { name: 'unknown'; stage: CsvStageResponse }
  | { name: 'running'; stage: CsvStageResponse; waiting: boolean; confirmed: boolean }
  | { name: 'done'; result: CsvImportResponse }
  | { name: 'failed'; result: CsvImportResponse }
  | { name: 'lost' };

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const rows = (n: number) =>
  n === 1 ? t('integrations.import.rowsOne') : t('integrations.import.rowsOther', { n: count(n) });

// Import (M18 S3): choose a CSV or Excel file, check it (nothing is added), tap Start import, then watch it run. The
// file is sent as it is and removed from the phone's cache after the upload, also when the upload fails. The import
// runs on the server: leaving this screen does not stop it, and Start is never sent twice for the same upload.
export default function ImportLeadsRoute() {
  return (
    <RequireRoute path="/integrations">
      {/* A key with the project: another client project starts the screen afresh (M23-39). */}
      <ProjectGate>{(projectId) => <Import key={projectId} projectId={projectId} />}</ProjectGate>
    </RequireRoute>
  );
}

function Import({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { api } = useSession();
  const offline = useOffline();
  const project = useProject();
  const projectName = project.status === 'ready' ? (project.project?.name ?? '') : '';
  const [phase, setPhase] = useState<Phase>({ name: 'choose' });
  // The picked file's name, for the check before Start. It is shown, never logged.
  const [fileName, setFileName] = useState('');
  const alive = useRef(true);
  // A second tap before the screen has drawn the state of the first must not open a second picker or send a second Start.
  const working = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const go = useCallback((next: Phase) => alive.current && setPhase(next), []);

  const finish = useCallback(
    (result: CsvImportResponse) => {
      // Leads and the connector list ask again when they are next in view.
      leadStore.touch();
      integrationsStore.bump();
      go(result.status === 'done' ? { name: 'done', result } : { name: 'failed', result });
    },
    [go],
  );

  const watch = useCallback(
    async (stage: CsvStageResponse, recovering: boolean) => {
      // After a lost answer the server has not yet said that the import began: until it does, the person must stay (M23-38).
      let confirmed = !recovering;
      go({ name: 'running', stage, waiting: false, confirmed });
      try {
        const last = await watchImport(() => api.csvImport(projectId, stage.uploadId), {
          stopped: () => !alive.current,
          wait,
          onUpdate: (s) => {
            if (confirmed || !startConfirmed(s)) return;
            confirmed = true;
            go({ name: 'running', stage, waiting: false, confirmed });
          },
          onWaiting: (waiting) => go({ name: 'running', stage, waiting, confirmed }),
          // While checking after a lost answer, "still waiting to start" ends the reading: Start may be tapped again.
          until: (s) =>
            s.status === 'done' || s.status === 'failed' || (recovering && s.status === 'staged'),
        });
        if (!last) return;
        if (last.status === 'staged')
          return go({ name: 'ready', stage, note: t('integrations.import.startFailed') });
        finish(last);
      } catch {
        // The progress cannot be read (an api answer, not a dropped connection). The import may be running, so Start is not offered.
        go({ name: 'lost' });
      }
    },
    [api, finish, go, projectId],
  );

  const choose = async () => {
    if (working.current) return;
    working.current = true;
    try {
      let file: PickedFile | null;
      try {
        file = await pickLeadFile();
      } catch {
        return go({ name: 'choose', problem: stageProblem(new FileUnreadable()) });
      }
      if (!file) return;
      go({ name: 'checking' });
      try {
        const stage = await stageFile(file, {
          read: readFile,
          send: (blob) => api.stageCsv(projectId, blob),
          remove: removeFile,
        });
        if (alive.current) setFileName(file.name);
        go({ name: 'ready', stage });
      } catch (e) {
        go({ name: 'choose', problem: stageProblem(e) });
      }
    } finally {
      working.current = false;
    }
  };

  const start = async (stage: CsvStageResponse) => {
    if (working.current) return;
    working.current = true;
    go({ name: 'starting', stage, lost: false });
    let started: CsvImportResponse | 'unknown';
    try {
      started = await startOnce({ projectId, uploadId: stage.uploadId }, stage.suggested, {
        start: (p, u, m) => api.startCsv(p, u, m),
        read: (p, u) => api.csvImport(p, u),
        onLostAnswer: () => go({ name: 'starting', stage, lost: true }),
      });
    } catch (e) {
      working.current = false;
      return go({
        name: 'ready',
        stage,
        note: noAnswer(e) ? t('integrations.import.startFailed') : startProblemText(e),
      });
    }
    working.current = false; // Start has been sent once; from here the screen only reads
    if (started === 'unknown') {
      go({ name: 'unknown', stage });
      return void watch(stage, true);
    }
    if (started.status === 'done' || started.status === 'failed') return finish(started);
    void watch(stage, false);
  };

  useAnnounce(announcement(phase)); // a message that appears in place is read out by a screen reader

  const again = () => go({ name: 'choose' });
  const leads = () => router.dismissTo('/leads');
  const busy = phase.name === 'checking' || phase.name === 'starting';

  return (
    <Screen
      edges={['bottom']}
      header={offline ? <OfflineNotice /> : undefined}
      footer={footerFor(phase, {
        offline,
        busy,
        onChoose: () => void choose(),
        onStart: (stage) => void start(stage),
        onAgain: again,
        onLeads: leads,
      })}
    >
      <Stack.Screen
        options={{ headerTitle: () => <ProjectTitle title={t('integrations.import.title')} /> }}
      />
      {phase.name === 'choose' ? (
        <>
          <Text>{t('integrations.import.intro')}</Text>
          <Text tone="muted">{t('integrations.import.limits')}</Text>
          {phase.problem ? (
            <View accessible accessibilityRole="alert" accessibilityLiveRegion="assertive">
              <Card style={styles.card}>
                <Text variant="bodyStrong">{phase.problem.title}</Text>
                <Text>{phase.problem.text}</Text>
              </Card>
            </View>
          ) : null}
        </>
      ) : null}
      {phase.name === 'checking' ? (
        <Text accessibilityLiveRegion="polite">{t('integrations.import.checking')}</Text>
      ) : null}
      {phase.name === 'ready' || phase.name === 'starting' || phase.name === 'unknown' ? (
        <Ready phase={phase} project={projectName} fileName={fileName} />
      ) : null}
      {phase.name === 'running' ? (
        <View style={styles.block} accessibilityLiveRegion="polite">
          <Text variant="section">
            {phase.confirmed
              ? t('integrations.import.runningTitle')
              : t('integrations.import.runningUnsureTitle')}
          </Text>
          {phase.confirmed ? (
            <Text variant="bodyStrong">
              {phase.stage.rowCount === 1
                ? t('integrations.import.runningRowsOne')
                : t('integrations.import.runningRowsOther', { n: count(phase.stage.rowCount) })}
            </Text>
          ) : null}
          <Text tone="muted">
            {phase.confirmed
              ? t('integrations.import.runningHint')
              : t('integrations.import.runningUnsureHint')}
          </Text>
          {phase.waiting ? <Notice icon="offline" text={t('integrations.import.waiting')} /> : null}
        </View>
      ) : null}
      {phase.name === 'done' ? <Result result={phase.result} /> : null}
      {phase.name === 'lost' ? (
        <View style={styles.block} accessibilityLiveRegion="assertive">
          <Notice icon="alert" text={t('integrations.import.progressLost')} />
        </View>
      ) : null}
      {phase.name === 'failed' ? (
        <View style={styles.block} accessibilityLiveRegion="assertive">
          <Notice icon="alert" text={t('integrations.import.failedTitle')} />
          <Text>{t('integrations.import.failedBody')}</Text>
        </View>
      ) : null}
    </Screen>
  );
}

/** What a screen reader says when the screen changes in place, or null when nothing needs saying. */
function announcement(phase: Phase): string | null {
  switch (phase.name) {
    case 'choose':
      return phase.problem ? `${phase.problem.title} ${phase.problem.text}` : null;
    case 'done':
      return t('integrations.import.doneTitle');
    case 'failed':
      return `${t('integrations.import.failedTitle')} ${t('integrations.import.failedBody')}`;
    case 'lost':
      return t('integrations.import.progressLost');
    default:
      return null;
  }
}

function footerFor(
  phase: Phase,
  a: {
    offline: boolean;
    busy: boolean;
    onChoose: () => void;
    onStart: (stage: CsvStageResponse) => void;
    onAgain: () => void;
    onLeads: () => void;
  },
) {
  switch (phase.name) {
    case 'choose':
      return (
        <Button
          variant="primary"
          icon="upload"
          label={t('integrations.import.choose')}
          disabled={a.offline}
          onPress={a.onChoose}
        />
      );
    case 'ready':
      return (
        <>
          <Button
            variant="primary"
            label={t('integrations.import.start')}
            disabled={a.offline}
            onPress={() => a.onStart(phase.stage)}
          />
          <Button
            label={t('integrations.import.chooseAnother')}
            disabled={a.offline}
            onPress={a.onChoose}
          />
        </>
      );
    case 'starting':
      return (
        <Button
          variant="primary"
          label={t('integrations.import.starting')}
          disabled
          onPress={() => {}}
        />
      );
    case 'done':
    case 'failed':
    case 'lost':
      return (
        <>
          <Button variant="primary" label={t('integrations.import.seeLeads')} onPress={a.onLeads} />
          <Button label={t('integrations.import.another')} onPress={a.onAgain} />
        </>
      );
    default:
      return undefined;
  }
}

function Ready({
  phase,
  project,
  fileName,
}: {
  phase: Extract<Phase, { name: 'ready' | 'starting' | 'unknown' }>;
  project: string;
  fileName: string;
}) {
  const { stage } = phase;
  return (
    <>
      <Text variant="section">{t('integrations.import.readyTitle')}</Text>
      {project ? <Text tone="muted">{t('integrations.import.goesTo', { project })}</Text> : null}
      <Card style={styles.card}>
        <Text variant="bodyStrong" numberOfLines={2}>
          {fileName}
        </Text>
        <Text tone="muted">{rows(stage.rowCount)}</Text>
      </Card>
      <Text variant="label" tone="muted">
        {t('integrations.import.columnsTitle')}
      </Text>
      <Card style={styles.card}>
        {columnRows(stage).map((c) => (
          <View
            key={c.key}
            style={styles.column}
            accessible
            accessibilityLabel={t('integrations.import.columnLine', {
              header: c.header,
              target: targetLabel(c.target),
            })}
          >
            <Text style={styles.header} numberOfLines={2}>
              {c.header}
            </Text>
            <Text tone="muted" style={styles.target}>
              {targetLabel(c.target)}
            </Text>
          </View>
        ))}
      </Card>
      <Text tone="muted">{t('integrations.import.columnsHint')}</Text>
      {phase.name === 'ready' && phase.note ? <Notice icon="alert" text={phase.note} /> : null}
      {phase.name === 'starting' && phase.lost ? (
        <Notice icon="offline" text={t('integrations.import.lostAnswer')} />
      ) : null}
      {phase.name === 'unknown' ? (
        <Notice icon="offline" text={t('integrations.import.lostAnswer')} />
      ) : null}
    </>
  );
}

function Result({ result }: { result: CsvImportResponse }) {
  const { sizeClass } = useSizeClass();
  const columns = kpiColumns(sizeClass);
  const more = skippedNotListed(result);
  return (
    <View style={styles.block} accessibilityLiveRegion="polite">
      <Text variant="section">{t('integrations.import.doneTitle')}</Text>
      <View style={styles.tiles}>
        {resultTiles(result).map((tile) => (
          <KpiTile key={tile.key} label={tile.label} value={tile.value} columns={columns} />
        ))}
      </View>
      {result.skips.length > 0 ? (
        <>
          <Text variant="label" tone="muted">
            {t('integrations.import.skippedTitle')}
          </Text>
          <Card style={styles.card}>
            {result.skips.map((s) => (
              <Text key={s.row}>{t('integrations.import.skipLine', { row: s.row })}</Text>
            ))}
          </Card>
        </>
      ) : null}
      {more > 0 ? <Text tone="muted">{t('integrations.import.skipMore', { n: more })}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[2] },
  block: { gap: space[3] },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  column: { flexDirection: 'row', justifyContent: 'space-between', gap: space[3] },
  header: { flex: 1 },
  target: { flexShrink: 0, maxWidth: '50%', textAlign: 'auto' },
});
