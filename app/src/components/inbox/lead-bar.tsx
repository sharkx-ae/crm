import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { InboxChat } from '../../contracts/inbox.ts';
import { saveErrorMessage } from '../../lib/api/error-message.ts';
import { inboxStore } from '../../lib/data/inbox-store.ts';
import { leadStore } from '../../lib/data/lead-store.ts';
import { t } from '../../lib/i18n/index.ts';
import { onceAtATime } from '../../lib/nav/once.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { StatusLabel } from '../leads/status-label.tsx';
import { Button } from '../ui/button.tsx';
import { ErrorText } from '../ui/error-text.tsx';
import { Text } from '../ui/text.tsx';
import { useToast } from '../ui/toast.tsx';

// The row under a chat's header (M10 S1). A chat is not a lead until a person marks it: with no lead there is one
// secondary button, "Mark as lead" (Send stays the one primary button on this screen). With a lead there is its status,
// which opens the mark sheet, and "Open lead". Offline, the buttons are off and say why.
export function LeadBar({
  chat,
  projectId,
  onChanged,
}: {
  chat: InboxChat;
  projectId: string;
  /** The chat changed on the server: load it again so this row shows the lead. */
  onChanged: () => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const [busy, setBusy] = useState(false);
  const [once] = useState(onceAtATime);
  const [error, setError] = useState<string | null>(null);
  const lead = chat.lead;

  const mark = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.markChatAsLead(projectId, chat.conversationId);
      toast(t('inbox.thread.markedAsLead'));
      inboxStore.bump();
      leadStore.touch(); // the Leads list reloads the next time it is shown
      onChanged();
    } catch (e) {
      setError(saveErrorMessage(e, t('inbox.thread.markFailed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.bar}>
      {lead ? (
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('inbox.thread.leadStatus', {
              status: t(`leads.status.${lead.status}`),
            })}
            accessibilityState={{ disabled: offline }}
            disabled={offline}
            onPress={() =>
              router.push({ pathname: '/lead-mark', params: { id: lead.id, projectId } })
            }
            style={[styles.status, offline && styles.off]}
          >
            <StatusLabel status={lead.status} />
          </Pressable>
          <View style={styles.grow}>
            <Button
              label={t('inbox.thread.openLead')}
              fullWidth={false}
              onPress={() =>
                router.push({ pathname: '/lead/[id]', params: { id: lead.id, projectId } })
              }
            />
          </View>
        </View>
      ) : (
        <Button
          label={t('inbox.thread.markAsLead')}
          icon="plus"
          fullWidth={false}
          loading={busy}
          disabled={offline}
          onPress={() => void once(mark)}
        />
      )}
      {offline ? (
        <Text tone="muted" variant="label">
          {t('leads.detail.offlineReason')}
        </Text>
      ) : null}
      {error ? <ErrorText text={error} /> : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    bar: {
      paddingHorizontal: space[4],
      paddingVertical: space[2],
      gap: space[1],
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: space[3], flexWrap: 'wrap' },
    grow: { flexShrink: 0 },
    status: {
      minHeight: MIN_TARGET,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      backgroundColor: colors.panel,
      paddingHorizontal: space[4],
      justifyContent: 'center',
    },
    off: { opacity: 0.5 },
  }),
);
