import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import type { LeadExportRequest } from '../contracts/leads.ts';
import { useLeadsQuery } from '../lib/data/leads-query.tsx';
import { reportsStore, useReportsStore } from '../lib/data/reports-store.ts';
import { getEnv } from '../lib/env.ts';
import { reportCsvText } from '../lib/export/build-report.ts';
import { exportErrorText } from '../lib/export/errors.ts';
import { leadColumns } from '../lib/export/labels.ts';
import { leadsFileName, reportFileName } from '../lib/export/names.ts';
import { ExportCancelled, writeLeadsCsv } from '../lib/export/run-leads.ts';
import { removeWhenSheetClosed, SharingUnavailable, shareFile } from '../lib/export/share.ts';
import { createExportFile, type ExportFile } from '../lib/export/temp-file.ts';
import { dayIn, receivedRange } from '../lib/format/day-range.ts';
import { t } from '../lib/i18n/index.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useOffline } from '../lib/net/use-offline.ts';
import { count } from '../lib/reports/numbers.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

type Kind = 'leads' | 'report';
type Phase =
  | { name: 'idle' }
  | { name: 'working'; rows: number | null }
  | { name: 'error'; text: string };

// Export (M18 S2): a CSV file for the leads on the Leads tab (with its filters) or for the report on screen, handed to the
// system share sheet. The file is written to the app's cache only for that, and removed when the sheet closes, when the
// export is cancelled or fails, at the next start and at sign-out. Cancel and failure leave nothing behind.
function ExportSheet() {
  const { kind: rawKind } = useLocalSearchParams<{ kind: string }>();
  const kind: Kind = rawKind === 'report' ? 'report' : 'leads';
  const router = useRouter();
  const { api } = useSession();
  const project = useProject();
  const offline = useOffline();
  const { filters } = useLeadsQuery();
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const [once] = useState(onceAtATime);
  const cancelled = useRef(false);
  const file = useRef<ExportFile | null>(null);
  const alive = useRef(true);
  const webUrl = getEnv().webUrl;

  const current = project.status === 'ready' ? project.project : null;
  // Only the answer for this project and for what is chosen now; null while a new one is loading.
  useReportsStore(); // the sheet follows the store: a new answer arriving turns Export off or on
  const answer = current ? reportsStore.exportable(current.id) : null;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancelled.current = true; // leaving the sheet stops the export
      if (file.current) file.current.remove();
    };
  }, []);

  const failClean = (text: string) => {
    file.current?.remove();
    file.current = null;
    if (alive.current) setPhase({ name: 'error', text });
  };

  const run = async () => {
    if (!current) return;
    cancelled.current = false;
    setPhase({ name: 'working', rows: kind === 'leads' ? 0 : null });
    const day = dayIn(current.timezone, new Date());
    try {
      if (kind === 'report') {
        if (!answer) return failClean(t('reports.export.failed'));
        const made = createExportFile(reportFileName(current.name, answer.from, answer.to));
        file.current = made;
        made.append(reportCsvText(answer));
      } else {
        const made = createExportFile(leadsFileName(current.name, day));
        file.current = made;
        const { rows } = await writeLeadsCsv({
          filter: {
            projectId: current.id,
            tab: filters.tab,
            q: filters.q || undefined,
            source: (filters.source ?? undefined) as LeadExportRequest['source'],
            owner: filters.owner ?? undefined,
            ...receivedRange(filters.received, current.timezone),
          },
          labels: leadColumns(),
          fetchChunk: (body) => api.exportLeads(body),
          write: made.append,
          cancelled: () => cancelled.current || !alive.current,
          onProgress: (n) => alive.current && setPhase({ name: 'working', rows: n }),
        });
        if (rows === 0) return failClean(t('reports.export.nothing'));
      }
      if (!file.current || !alive.current) return;
      const ready = file.current;
      try {
        await shareFile(ready.uri);
      } catch (e) {
        ready.remove();
        file.current = null;
        if (alive.current) {
          setPhase({
            name: 'error',
            text:
              e instanceof SharingUnavailable
                ? t('reports.export.unavailable')
                : t('reports.export.failed'),
          });
        }
        return;
      }
      // The sheet is closed (or, on Android, about to be): the file does not outlive it.
      file.current = null;
      removeWhenSheetClosed(ready.remove);
      if (alive.current) router.back();
    } catch (e) {
      if (e instanceof ExportCancelled) {
        file.current?.remove();
        file.current = null;
        if (alive.current) setPhase({ name: 'idle' });
        return;
      }
      failClean(exportErrorText(e));
    }
  };

  const cancel = () => {
    cancelled.current = true;
  };

  const openWeb = () => {
    if (!webUrl || !current) return;
    const page = kind === 'report' ? 'reports' : 'leads';
    void Linking.openURL(`${webUrl}/p/${current.id}/${page}`);
  };

  const working = phase.name === 'working';
  return (
    <SheetContent
      title={t('reports.export.title')}
      footer={
        working ? (
          <Button label={t('reports.export.cancel')} onPress={cancel} />
        ) : (
          <>
            <Button
              variant="primary"
              icon="share"
              label={t('reports.export.csv')}
              disabled={offline || !current || (kind === 'report' && !answer)}
              onPress={() => void once(run)}
            />
            <Button
              label={t('reports.export.web')}
              disabled={!webUrl || !current}
              onPress={openWeb}
            />
          </>
        )
      }
    >
      <Notice
        icon="info"
        text={t(kind === 'report' ? 'reports.export.leavesReport' : 'reports.export.leavesLeads')}
      />
      {kind === 'report' ? <Text tone="muted">{t('reports.export.pdfOnWeb')}</Text> : null}
      {working ? (
        <View style={styles.progress} accessibilityLiveRegion="polite">
          <Text variant="bodyStrong">{t('reports.export.preparing')}</Text>
          {phase.rows !== null && phase.rows > 0 ? (
            <Text tone="muted">
              {phase.rows === 1
                ? t('reports.export.progressOne')
                : t('reports.export.progressOther', { n: count(phase.rows) })}
            </Text>
          ) : null}
        </View>
      ) : null}
      {phase.name === 'error' ? <Notice icon="alert" text={phase.text} /> : null}
      {offline ? <Notice icon="offline" text={t('integrations.offlineReason')} /> : null}
      {!webUrl ? <Text tone="muted">{t('reports.export.noWebUrl')}</Text> : null}
    </SheetContent>
  );
}

export default function ExportRoute() {
  const { kind } = useLocalSearchParams<{ kind: string }>();
  // Reports is a Menu row with its own guard; the Leads tab is open to every role.
  return kind === 'report' ? (
    <RequireRoute path="/reports">
      <ExportSheet />
    </RequireRoute>
  ) : (
    <RequireSession>
      <ExportSheet />
    </RequireSession>
  );
}

const styles = StyleSheet.create({ progress: { gap: space[1] } });
