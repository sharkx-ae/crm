import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { LeadDetail } from '../../contracts/leads.ts';
import { saveErrorMessage } from '../../lib/api/error-message.ts';
import { inboxStore } from '../../lib/data/inbox-store.ts';
import { leadStore } from '../../lib/data/lead-store.ts';
import { t } from '../../lib/i18n/index.ts';
import { nameEdit } from '../../lib/leads/name-edit.ts';
import { onceAtATime } from '../../lib/nav/once.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { MAX_FONT_SCALE, MIN_TARGET, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { ErrorText } from '../ui/error-text.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';
import { useToast } from '../ui/toast.tsx';

// The lead's name in the detail header, with the quick edit (M10 S9): a pencil (48 pt) swaps the name for a text field in
// the same place with a thin line under it, a tick and a cross. The Done key saves. An empty name cannot be saved, an
// unchanged one closes without a call, a failure keeps the field open with what was typed. Staff only: a client user
// gets the plain name (the api answers 403 for them anyway). The name belongs to the person, so on success the Leads
// list and the chats reload.
export function LeadName({
  id,
  projectId,
  name,
  canEdit,
}: {
  id: string;
  projectId: string;
  name: string | null;
  canEdit: boolean;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [once] = useState(onceAtATime);
  const [error, setError] = useState<string | null>(null);

  const open = () => {
    setTyped(name ?? '');
    setError(null);
    setEditing(true);
  };
  const close = () => {
    setEditing(false);
    setError(null);
  };

  const save = async () => {
    const edit = nameEdit(name, typed);
    if (edit.kind === 'empty') return;
    if (edit.kind === 'unchanged') return close();
    setBusy(true);
    setError(null);
    try {
      const done = await api.updateLeadName(id, { projectId, name: edit.name });
      leadStore.patch(id, done.lead as LeadDetail['lead']);
      inboxStore.bump();
      toast(t('leads.detail.nameSaved'));
      setEditing(false);
    } catch (e) {
      setError(saveErrorMessage(e, t('leads.detail.nameFailed'))); // the field stays open with what was typed
    } finally {
      setBusy(false);
    }
  };

  if (!editing) {
    return (
      <View style={styles.row}>
        <Text variant="section" accessibilityRole="header" style={styles.flex}>
          {name ?? t('leads.detail.unnamed')}
        </Text>
        {canEdit ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('leads.detail.editName')}
            accessibilityHint={offline ? t('leads.detail.offlineReason') : undefined}
            accessibilityState={{ disabled: offline }}
            disabled={offline}
            onPress={open}
            style={[styles.target, offline && styles.off]}
          >
            <Icon name="edit" size={20} color={colors.inkMuted} />
          </Pressable>
        ) : null}
      </View>
    );
  }

  const empty = nameEdit(name, typed).kind === 'empty';
  return (
    <View>
      <View style={styles.row}>
        <TextInput
          autoFocus
          selectTextOnFocus
          value={typed}
          onChangeText={setTyped}
          onSubmitEditing={() => void once(save)}
          returnKeyType="done"
          maxLength={120}
          editable={!busy}
          accessibilityLabel={t('leads.detail.nameField')}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          selectionColor={colors.accent}
          style={styles.input}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('leads.detail.saveName')}
          accessibilityState={{ disabled: empty || busy }}
          disabled={empty || busy}
          onPress={() => void once(save)}
          style={[styles.target, (empty || busy) && styles.off]}
        >
          <Icon name="check" size={22} color={colors.accent} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('leads.detail.cancelName')}
          disabled={busy}
          onPress={close}
          style={styles.target}
        >
          <Icon name="close" size={22} color={colors.inkMuted} />
        </Pressable>
      </View>
      {error ? <ErrorText text={error} /> : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
    flex: { flex: 1 },
    target: {
      minWidth: MIN_TARGET,
      minHeight: MIN_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
    },
    off: { opacity: 0.4 },
    // Same place and size as the heading, only a thin line under it and no box.
    input: {
      flex: 1,
      minHeight: MIN_TARGET,
      color: colors.ink,
      fontSize: 22,
      paddingVertical: space[1],
      paddingHorizontal: 0,
      borderBottomWidth: 1,
      borderBottomColor: colors.accent,
    },
  }),
);
