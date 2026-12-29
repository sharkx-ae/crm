import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { SourceMark } from '../components/leads/source-mark.tsx';
import { sourceName } from '../components/leads/source-tag.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Chip } from '../components/ui/chip.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { TextLink } from '../components/ui/text-link.tsx';
import { leadStatus } from '../contracts/common.ts';
import { pipelineStore, usePipeline } from '../lib/data/pipeline-store.ts';
import { t } from '../lib/i18n/index.ts';
import { useLargeText } from '../lib/layout/use-large-text.ts';
import { SOURCE_CODES } from '../lib/leads/source.ts';
import { once } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import {
  type BoardFilters,
  boardFilterCount,
  NO_BOARD_FILTERS,
  readDates,
} from '../lib/pipeline/board.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { space } from '../theme/theme.ts';

const DAY = {
  placeholder: '2026-12-26',
  keyboardType: 'numbers-and-punctuation',
  autoCorrect: false,
  maxLength: 10,
} as const;

// The board's filters (M14 S2): received dates, source and status, used when Apply is pressed. The app has no date
// picker (it would be a new package), so a day is typed, as on the Reports range sheet.
function FilterSheet() {
  const large = useLargeText();
  const router = useRouter();
  const project = useProject();
  const zone = project.status === 'ready' && project.project ? project.project.timezone : 'UTC';
  const { filters } = usePipeline();
  const [from, setFrom] = useState(filters.from ?? '');
  const [to, setTo] = useState(filters.to ?? '');
  const [source, setSource] = useState(filters.source);
  const [status, setStatus] = useState(filters.status);
  const [problem, setProblem] = useState<'format' | 'order' | null>(null);

  const [close] = useState(once);
  const use = (next: BoardFilters) =>
    close(() => {
      pipelineStore.setFilters(next);
      router.back();
    });
  const apply = () => {
    const dates = readDates(from, to);
    if (typeof dates === 'string') return setProblem(dates);
    use({ ...dates, source, status });
  };

  return (
    <SheetContent
      title={t('pipeline.filters.title')}
      action={
        boardFilterCount(filters) > 0 ? (
          <TextLink label={t('pipeline.filters.clear')} onPress={() => use(NO_BOARD_FILTERS)} />
        ) : undefined
      }
      footer={<Button variant="primary" label={t('pipeline.filters.apply')} onPress={apply} />}
    >
      <View style={styles.group}>
        <Text variant="label" tone="muted">
          {t('pipeline.filters.received')}
        </Text>
        <View style={styles.dates}>
          <View style={[styles.day, large && styles.dayWhole]}>
            <TextField
              {...DAY}
              label={t('pipeline.filters.from')}
              value={from}
              onChangeText={(v) => {
                setFrom(v);
                setProblem(null);
              }}
            />
          </View>
          <View style={[styles.day, large && styles.dayWhole]}>
            <TextField
              {...DAY}
              label={t('pipeline.filters.to')}
              value={to}
              onChangeText={(v) => {
                setTo(v);
                setProblem(null);
              }}
            />
          </View>
        </View>
        {problem ? <Notice icon="alert" text={t(`pipeline.filters.problem.${problem}`)} /> : null}
        <Text tone="muted">{t('pipeline.filters.hint', { zone })}</Text>
      </View>
      <View style={styles.group}>
        <Text variant="label" tone="muted">
          {t('pipeline.filters.source')}
        </Text>
        <View style={styles.wrap}>
          {SOURCE_CODES.map((s) => (
            <Chip
              key={s}
              label={sourceName(s)}
              leading={<SourceMark source={s} size={20} />}
              selected={source === s}
              onPress={() => setSource(source === s ? null : s)}
            />
          ))}
        </View>
      </View>
      <View style={styles.group}>
        <Text variant="label" tone="muted">
          {t('pipeline.filters.status')}
        </Text>
        <View style={styles.wrap}>
          {leadStatus.options.map((s) => (
            <Chip
              key={s}
              label={t(`leads.status.${s}`)}
              selected={status === s}
              onPress={() => setStatus(status === s ? null : s)}
            />
          ))}
        </View>
      </View>
    </SheetContent>
  );
}

export default function PipelineFilters() {
  return (
    <RequireRoute path="/pipeline">
      <FilterSheet />
    </RequireRoute>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[2] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  dates: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  day: { flexGrow: 1, flexBasis: 140 },
  // With large text half a row cuts a date, so From and To stand under each other (M24 S2).
  dayWhole: { flexBasis: '100%' },
});
