import { useNavigation, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Screen } from '../../components/layout/screen.tsx';
import { Notice } from '../../components/states/notice.tsx';
import { Button } from '../../components/ui/button.tsx';
import { TextField } from '../../components/ui/text-field.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ticketStore } from '../../lib/data/ticket-store.ts';
import { t } from '../../lib/i18n/index.ts';
import { newRequestId } from '../../lib/inbox/composer.ts';
import { alertGone } from '../../lib/nav/alert-gone.ts';
import { saveThen } from '../../lib/nav/save-then.ts';
import { useStillOpen } from '../../lib/nav/use-still-open.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { RequireSession } from '../../lib/session/require-session.tsx';
import { useSession } from '../../lib/session/session-context.tsx';
import {
  canSendTicket,
  hasTypedText,
  TICKET_MESSAGE_MAX,
  TICKET_SUBJECT_MAX,
  ticketProblems,
} from '../../lib/support/form.ts';
import { ticketSender } from '../../lib/support/sender.ts';
import { space } from '../../theme/theme.ts';

// The part of the navigation object that the leave guard uses (the router's own types leave it out).
type LeaveGuard = {
  addListener: (
    event: 'beforeRemove',
    cb: (e: { preventDefault: () => void; data: { action: unknown } }) => void,
  ) => () => void;
  dispatch: (action: never) => void;
};

// The new-ticket form (M11 S2), a pushed screen: a long message and the keyboard need the full height. Nothing typed is
// saved on the phone; going back with text asks first. Send stays above the keyboard. A failed or offline send keeps the
// text and the same request id, so a retry never makes a second ticket.
function NewTicket() {
  const router = useRouter();
  const stillOpen = useStillOpen();
  const navigation = useNavigation() as unknown as LeaveGuard;
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const project = useProject();
  const projectId = project.status === 'ready' ? project.project?.id : undefined;
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sender = useRef(ticketSender((body) => api.createTicket(body), newRequestId)).current;
  const done = useRef(false);

  const dirty = hasTypedText(subject, message);
  useEffect(() => {
    // The iOS swipe, the header Back and Android Back all pass through here.
    return navigation.addListener('beforeRemove', (e) => {
      if (done.current || !dirty || busy) return;
      e.preventDefault();
      Alert.alert(t('support.form.discardTitle'), undefined, [
        { text: t('support.form.keep'), style: 'cancel' },
        {
          text: t('support.form.discard'),
          style: 'destructive',
          onPress: () => navigation.dispatch(e.data.action as never),
        },
      ]);
    });
  }, [navigation, dirty, busy]);

  const problems = ticketProblems(subject, message);
  const subjectError =
    touched && problems.subject
      ? t(problems.subject === 'short' ? 'support.form.subjectShort' : 'support.form.subjectLong')
      : null;
  const messageError =
    touched && problems.message
      ? t(problems.message === 'empty' ? 'support.form.messageEmpty' : 'support.form.messageLong')
      : null;

  const send = async () => {
    setTouched(true);
    if (busy || !projectId || !canSendTicket(subject, message)) return;
    setBusy(true);
    setError(null);
    await saveThen({
      save: async () => {
        await sender.send(projectId, subject.trim(), message.trim());
        done.current = true;
        ticketStore.bump(); // the list shows the new ticket first when it comes back into view
        toast(t('support.form.sent'));
      },
      stillOpen,
      leave: () => router.back(),
      failed: t('support.form.failed'),
      inSheet: setError,
      gone: alertGone(t('states.error.title')),
      end: () => setBusy(false),
    });
  };

  return (
    <Screen
      edges={['bottom']}
      footer={
        <>
          {offline ? <Notice icon="offline" text={t('support.form.offlineReason')} /> : null}
          <Button
            variant="primary"
            label={busy ? t('support.form.sending') : t('support.form.send')}
            loading={busy}
            disabled={offline || !projectId}
            onPress={send}
          />
        </>
      }
    >
      <View style={styles.form}>
        <TextField
          label={t('support.form.subject')}
          value={subject}
          onChangeText={setSubject}
          maxLength={TICKET_SUBJECT_MAX + 20}
          returnKeyType="next"
          error={subjectError}
          editable={!busy}
        />
        <TextField
          label={t('support.form.message')}
          value={message}
          onChangeText={setMessage}
          multiline
          maxLength={TICKET_MESSAGE_MAX + 200}
          textAlignVertical="top"
          error={messageError}
          editable={!busy}
        />
        {error ? <Notice icon="alert" text={error} /> : null}
      </View>
    </Screen>
  );
}

export default function NewTicketScreen() {
  return (
    <RequireSession>
      <NewTicket />
    </RequireSession>
  );
}

const styles = StyleSheet.create({ form: { gap: space[4] } });
