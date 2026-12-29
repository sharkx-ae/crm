import { useState } from 'react';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { reportsStore, useReportsStore } from '../lib/data/reports-store.ts';
import { t } from '../lib/i18n/index.ts';
import { useClose } from '../lib/nav/use-close.ts';
import { cleanDay, dateProblem } from '../lib/reports/query.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { RequireSession } from '../lib/session/require-session.tsx';

// Custom dates (M18 S1): both days, at most 366 days, as days in the client project's time zone. There is no date picker
// in the app (it would be a new package), so each day is typed as year-month-day; the sheet says so and reads dots,
// slashes and spaces too.
function RangeSheet() {
  const close = useClose();
  const project = useProject();
  const { choice, last } = useReportsStore();
  const zone = project.status === 'ready' && project.project ? project.project.timezone : '';
  const start = choice.range.kind === 'custom' ? choice.range : last;
  const [from, setFrom] = useState(start?.from ?? '');
  const [to, setTo] = useState(start?.to ?? '');
  const [problem, setProblem] = useState<string | null>(null);

  const apply = () => {
    const [a, b] = [cleanDay(from), cleanDay(to)];
    const why = dateProblem(a, b);
    if (why) {
      setProblem(t(`reports.custom.problem.${why}`));
      return;
    }
    reportsStore.setRange({ kind: 'custom', from: a, to: b });
    close();
  };

  return (
    <SheetContent
      title={t('reports.custom.title')}
      footer={<Button variant="primary" label={t('reports.custom.done')} onPress={apply} />}
    >
      <TextField
        label={t('reports.custom.from')}
        value={from}
        onChangeText={(v) => {
          setFrom(v);
          setProblem(null);
        }}
        placeholder="2026-10-01"
        keyboardType="numbers-and-punctuation"
        autoCorrect={false}
        maxLength={10}
        returnKeyType="next"
      />
      <TextField
        label={t('reports.custom.to')}
        value={to}
        onChangeText={(v) => {
          setTo(v);
          setProblem(null);
        }}
        placeholder="2026-12-26"
        keyboardType="numbers-and-punctuation"
        autoCorrect={false}
        maxLength={10}
        returnKeyType="done"
        onSubmitEditing={apply}
      />
      <Text tone="muted">{t('reports.custom.hint', { zone })}</Text>
      {problem ? <Notice icon="alert" text={problem} /> : null}
    </SheetContent>
  );
}

export default function ReportsRangeRoute() {
  return (
    <RequireSession>
      <RangeSheet />
    </RequireSession>
  );
}
