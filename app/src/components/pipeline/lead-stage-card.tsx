import { useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';
import { usePipeline } from '../../lib/data/pipeline-store.ts';
import { t } from '../../lib/i18n/index.ts';
import { findCard } from '../../lib/pipeline/board.ts';
import { space } from '../../theme/theme.ts';
import { Notice } from '../states/notice.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Text } from '../ui/text.tsx';

/**
 * The stage of a lead that was opened from Pipeline, with the same "Move to" as its card (M14 S3). The board knows the
 * stage, the lead's own answer does not, so without the board there is nothing to show.
 */
export function LeadStageCard({ id, projectId }: { id: string; projectId: string }) {
  const router = useRouter();
  const { board, notice } = usePipeline();
  const found = findCard(board, id);
  if (!found) return null;
  return (
    <Card style={styles.card}>
      <Text variant="label" tone="muted">
        {t('pipeline.stage')}
      </Text>
      <Text>{found.stage.name}</Text>
      {notice ? <Notice icon="alert" text={notice} /> : null}
      <Button
        icon="move"
        label={t('pipeline.moveTo')}
        onPress={() => router.push({ pathname: '/pipeline-move', params: { id, projectId } })}
      />
    </Card>
  );
}

const styles = StyleSheet.create({ card: { gap: space[2] } });
