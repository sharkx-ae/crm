import { t } from '../../lib/i18n/index.ts';
import { useClose } from '../../lib/nav/use-close.ts';
import { SheetContent } from '../layout/sheet.tsx';
import { Button } from '../ui/button.tsx';

/** A sheet with nobody to act on: opened by a link, or the client project changed under it. */
export function GoneSheet() {
  const close = useClose();
  return (
    <SheetContent
      title={t('users.gone')}
      compact
      footer={<Button label={t('common.close')} onPress={close} />}
    >
      {null}
    </SheetContent>
  );
}
