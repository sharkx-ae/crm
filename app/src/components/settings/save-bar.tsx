import { StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { space } from '../../theme/theme.ts';
import { Notice } from '../states/notice.tsx';
import { Button } from '../ui/button.tsx';

/**
 * Discard and Save, shown only when something changed (M17). `secondary` is the website's, which sits in its card: the
 * screen keeps one primary button.
 */
export function SaveBar({
  dirty,
  busy,
  notice,
  invalid = false,
  label = t('common.saveChanges'),
  secondary = false,
  onSave,
  onDiscard,
}: {
  dirty: boolean;
  busy: boolean;
  notice: string | null;
  /** The api would refuse what is on screen: the reason is shown with the field. */
  invalid?: boolean;
  label?: string;
  secondary?: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const offline = useOffline();
  // A save that failed leaves the form changed: once it is not, its message is old.
  if (!dirty) return null;
  return (
    <View style={styles.bar}>
      {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
      {notice ? <Notice icon="alert" text={notice} /> : null}
      <View style={styles.row}>
        <View style={styles.cell}>
          <Button label={t('common.discard')} disabled={busy} onPress={onDiscard} />
        </View>
        <View style={styles.cell}>
          <Button
            variant={secondary ? 'secondary' : 'primary'}
            label={busy ? t('common.saving') : label}
            loading={busy}
            disabled={offline || invalid}
            onPress={onSave}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { gap: space[2] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  cell: { flexGrow: 1, minWidth: 140 },
});
