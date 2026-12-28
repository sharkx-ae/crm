import { useRouter } from 'expo-router';
import { t } from '../../lib/i18n/index.ts';
import { SheetContent } from '../layout/sheet.tsx';
import { Button } from '../ui/button.tsx';
import { Text } from '../ui/text.tsx';

/** A stage sheet whose client project or stage is no longer the one it was opened for: it says so and saves nothing. */
export function ClosedSheet({ message }: { message: 'stages.closed' | 'stages.gone' }) {
  const router = useRouter();
  return (
    <SheetContent
      title={t('stages.title')}
      compact
      footer={<Button label={t('common.close')} onPress={() => router.back()} />}
    >
      <Text>{t(message)}</Text>
    </SheetContent>
  );
}
