import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { ProjectGate } from '../components/integrations/project-gate.tsx';
import { NotFoundScreen } from '../components/layout/not-found.tsx';
import { ProjectTitle } from '../components/layout/project-title.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { isSessionOver } from '../lib/api/error.ts';
import { usersChanged } from '../lib/data/signal.ts';
import { t } from '../lib/i18n/index.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useLeaveGuard } from '../lib/nav/use-leave-guard.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { canSend, emailOk, inviteBody, inviteDone, usersPath } from '../lib/users/view.ts';
import { inviteFailure } from '../lib/users/write.ts';
import { space } from '../theme/theme.ts';

// Invite a manager (`projectId` null) or a client user (M17 S1, M19 S2). A lost answer is told, never sent again by
// itself.
function InviteForm({ projectId }: { projectId: string | null }) {
  const router = useRouter();
  const { api } = useSession();
  const project = useProject();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const [once] = useState(onceAtATime);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const leave = useLeaveGuard(name !== '' || email !== '');
  const kind = projectId === null ? 'team' : 'client';
  const title = t(`users.${kind}.inviteTitle`);
  const projectName = project.status === 'ready' ? (project.project?.name ?? '') : '';

  const send = () =>
    once(async () => {
      setTouched(true);
      if (!emailOk(email)) return;
      setBusy(true);
      setNotice(null);
      setFieldError(null);
      try {
        const user = await api.inviteUser(inviteBody(projectId, name, email));
        usersChanged.bump();
        toast(t(`users.${inviteDone(user)}`, { name: user.name, email: email.trim() }));
        if (!stillOpen()) return;
        leave();
        router.back();
      } catch (e) {
        if (isSessionOver(e)) return;
        usersChanged.bump(); // an email that could not be sent, or a lost answer: the person may be listed already
        const failure = inviteFailure(e);
        if ('gone' in failure) {
          toast(failure.gone, 'error');
          if (!stillOpen()) return;
          leave();
          router.back();
          return;
        }
        const text = 'field' in failure ? t(failure.field) : failure.text;
        if (!stillOpen()) return Alert.alert(title, text);
        if ('field' in failure) setFieldError(text);
        else setNotice(text);
        setBusy(false);
      }
    });

  return (
    <Screen
      edges={['bottom']}
      width="form"
      footer={
        <>
          {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
          {notice ? <Notice icon="alert" text={notice} /> : null}
          <Button
            variant="primary"
            label={t(busy ? 'users.form.submitting' : 'users.form.submit')}
            loading={busy}
            disabled={offline || !canSend(name, email)}
            onPress={() => void send()}
          />
        </>
      }
    >
      <View style={styles.form}>
        <Text tone="muted">{t(`users.${kind}.inviteDescription`, { name: projectName })}</Text>
        <TextField
          label={t('users.form.name')}
          value={name}
          onChangeText={(v) => {
            setName(v);
            setNotice(null);
          }}
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={120}
          editable={!busy}
        />
        <TextField
          label={t('users.form.email')}
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            setFieldError(null);
            setNotice(null);
          }}
          onBlur={() => setTouched(true)}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={254}
          editable={!busy}
          error={
            fieldError ??
            (touched && email.trim() !== '' && !emailOk(email) ? t('users.form.emailError') : null)
          }
        />
        <Text tone="muted">{t('users.form.help')}</Text>
      </View>
    </Screen>
  );
}

// Guarded by the kind it invites: a manager who opens the manager form by a link finds nothing.
function Guarded() {
  const { kind } = useLocalSearchParams<{ kind: string }>();
  if (kind === 'manager')
    return (
      <RequireRoute path={usersPath(null)}>
        <Stack.Screen options={{ title: t('users.team.inviteTitle') }} />
        <InviteForm projectId={null} />
      </RequireRoute>
    );
  if (kind !== 'client') return <NotFoundScreen />;
  return (
    <RequireRoute path="/settings/client-users">
      <Stack.Screen
        options={{ headerTitle: () => <ProjectTitle title={t('users.client.inviteTitle')} /> }}
      />
      <ProjectGate>{(id) => <InviteForm key={id} projectId={id} />}</ProjectGate>
    </RequireRoute>
  );
}

export default function UserInviteRoute() {
  return (
    <RequireSession>
      <Guarded />
    </RequireSession>
  );
}

const styles = StyleSheet.create({ form: { gap: space[4] } });
