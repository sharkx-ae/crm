import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { SheetContent } from '../components/layout/sheet.tsx';
import { leadCount } from '../components/pipeline/stage-chips.tsx';
import { Notice } from '../components/states/notice.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { Text } from '../components/ui/text.tsx';
import { usePipeline } from '../lib/data/pipeline-store.ts';
import { useMoveLead } from '../lib/data/use-move-lead.ts';
import { t } from '../lib/i18n/index.ts';
import { once } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useOffline } from '../lib/net/use-offline.ts';
import { findCard } from '../lib/pipeline/board.ts';

// "Move to" (M14 S3): every stage with its total, the lead's own one ticked. A tap moves the lead and closes the sheet;
// the result is a toast, or a notice on the screen behind.
function MoveSheet() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const router = useRouter();
  const offline = useOffline();
  const { board } = usePipeline();
  const move = useMoveLead();
  const [close] = useState(once);
  const found = findCard(board, id);
  if (!board || !found)
    return (
      <SheetContent title={t('pipeline.moveTo')}>
        <Text>{t('pipeline.leadGone')}</Text>
      </SheetContent>
    );
  return (
    <SheetContent title={t('pipeline.moveTo')}>
      <Text tone="muted">
        {t('pipeline.moveBody', { name: found.card.name ?? t('leads.detail.unnamed') })}
      </Text>
      {offline ? <Notice icon="offline" text={t('pipeline.moveOffline')} /> : null}
      {board.columns.map(({ stage, total }) => (
        <OptionRow
          key={stage.id}
          title={stage.name}
          hint={leadCount(total)}
          selected={stage.id === found.stage.id}
          disabled={offline}
          onPress={() =>
            close(() => {
              router.back();
              if (stage.id !== found.stage.id) void move(projectId, id, stage);
            })
          }
        />
      ))}
    </SheetContent>
  );
}

export default function PipelineMove() {
  return (
    <RequireRoute path="/pipeline">
      <MoveSheet />
    </RequireRoute>
  );
}
