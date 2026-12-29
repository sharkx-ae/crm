import { SheetContent } from '../components/layout/sheet.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { setupStore, useSetup } from '../lib/data/setup-store.ts';
import { t } from '../lib/i18n/index.ts';
import { MAPPING_TARGETS, targetLabel, targetOf } from '../lib/integrations/setup.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useClose } from '../lib/nav/use-close.ts';

// Where one form question goes (M16 S3): the web's six targets, one tap, the sheet closes. Nothing is saved here: the
// fields screen saves all forms with one press.
function TargetSheet() {
  const close = useClose();
  const { drafts, pick } = useSetup();
  const current = pick ? targetOf(drafts[pick.formId] ?? {}, pick.question) : null;
  return (
    <SheetContent title={pick?.question ?? t('integrations.setup.targetTitle')}>
      {MAPPING_TARGETS.map((target) => (
        <OptionRow
          key={target}
          title={targetLabel(target)}
          selected={target === current}
          onPress={() => {
            if (pick) setupStore.setTarget(pick.formId, pick.question, target);
            close();
          }}
        />
      ))}
    </SheetContent>
  );
}

export default function SetupTarget() {
  return (
    <RequireRoute path="/integrations">
      <TargetSheet />
    </RequireRoute>
  );
}
