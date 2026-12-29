import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { BasicsFields } from '../components/clients/basics-fields.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { isSessionOver } from '../lib/api/error.ts';
import { saveErrorMessage } from '../lib/api/error-message.ts';
import { type CreateResult, createClient, findCreated, NONE_LOST } from '../lib/clients/create.ts';
import {
  type ClientForm,
  conflictField,
  EMPTY_CLIENT,
  emailOk,
  hasBasics,
  toCreateRequest,
  websiteOk,
} from '../lib/clients/form.ts';
import { clientsChanged } from '../lib/data/signal.ts';
import { t } from '../lib/i18n/index.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useLeaveGuard } from '../lib/nav/use-leave-guard.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

// New client project (M19 S1), super admin only. A lost answer is never followed by a second create: the list is read and
// the name looked for first (lib/clients/create.ts).
function NewClient() {
  const router = useRouter();
  const { api } = useSession();
  const project = useProject();
  const toast = useToast();
  const offline = useOffline();
  const [form, setForm] = useState<ClientForm>(EMPTY_CLIENT);
  const [touched, setTouched] = useState(false);
  const [once] = useState(onceAtATime); // a second tap before the screen is drawn again
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<'name' | 'email' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The answer was lost and the list could not be read: the button only looks again. */
  const [unsure, setUnsure] = useState(false);
  const before = useRef<string[] | null>(null);
  const lost = useRef(NONE_LOST()).current;
  const leave = useLeaveGuard(JSON.stringify(form) !== JSON.stringify(EMPTY_CLIENT));
  const stillOpen = useStillOpen();
  /** The answer came after the form was closed: there is no form to show it in. */
  const say = (text: string) =>
    stillOpen() ? setNotice(text) : Alert.alert(form.name.trim(), text);
  const change = (patch: Partial<ClientForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setConflict(null);
    setNotice(null);
  };
  const locked = busy || unsure;

  const finish = (res: CreateResult) => {
    if (res.kind === 'unknown') {
      setUnsure(true);
      return say(t('clients.form.unknown'));
    }
    setUnsure(false);
    if (res.kind === 'notCreated') return say(t('clients.form.notCreated'));
    if (res.kind === 'nameTaken')
      return stillOpen() ? setConflict('name') : say(t('clients.form.nameTaken'));
    const params = { name: form.name.trim(), email: form.email.trim() };
    toast(
      res.firstUser
        ? t(
            res.firstUser === 'active' ? 'clients.form.createdAdded' : 'clients.form.created',
            params,
          )
        : t('clients.form.createdOnly', params),
    );
    clientsChanged.bump();
    // Someone who left the form stays where they are, in the client project they are in.
    project.reload(stillOpen() ? res.id : undefined);
    if (!stillOpen()) return;
    leave();
    router.dismissTo('/overview');
  };

  const submit = async () => {
    setTouched(true);
    if (!hasBasics(form) || !websiteOk(form.website) || !emailOk(form.email)) return;
    setBusy(true);
    setNotice(null);
    // The ones that were there before the first try: a lost answer never takes one of those for the new one.
    if (project.status === 'ready') before.current ??= project.options.map((o) => o.id);
    const known = before.current ?? [];
    try {
      finish(
        unsure
          ? await findCreated(api, form.name, known)
          : await createClient(api, toCreateRequest(form), known, lost),
      );
    } catch (e) {
      if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell the next person
      const field = conflictField(e);
      if (field && stillOpen()) setConflict(field);
      else if (field)
        say(t(field === 'name' ? 'clients.form.nameTaken' : 'clients.form.emailTaken'));
      else say(saveErrorMessage(e, t('clients.form.failed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      edges={['bottom']}
      footer={
        <>
          {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
          {notice ? <Notice icon="alert" text={notice} /> : null}
          <Button
            variant="primary"
            label={t(
              busy
                ? 'clients.form.submitting'
                : unsure
                  ? 'clients.form.check'
                  : 'clients.form.submit',
            )}
            loading={busy}
            disabled={offline || !hasBasics(form)}
            onPress={() => void once(submit)}
          />
        </>
      }
    >
      <View style={styles.form}>
        <BasicsFields
          value={form}
          onChange={change}
          disabled={locked}
          nameError={conflict === 'name' ? t('clients.form.nameTaken') : null}
        />
        <View style={styles.group}>
          <Text variant="label" tone="muted">
            {t('clients.form.type')}
          </Text>
          {(['b2c', 'b2b'] as const).map((type) => (
            <OptionRow
              key={type}
              title={t(`clients.type.${type}`)}
              selected={form.businessType === type}
              disabled={locked}
              onPress={() => change({ businessType: type })}
            />
          ))}
          <Text tone="muted">{t('clients.form.typeHint')}</Text>
        </View>
        <TextField
          label={t('clients.form.website')}
          value={form.website}
          onChangeText={(website) => change({ website })}
          placeholder={t('clients.form.websitePlaceholder')}
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={200}
          error={touched && !websiteOk(form.website) ? t('clients.form.websiteInvalid') : null}
          editable={!locked}
        />
        <View style={styles.group}>
          <TextField
            label={t('clients.form.email')}
            value={form.email}
            onChangeText={(email) => change({ email })}
            placeholder={t('clients.form.emailPlaceholder')}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={254}
            error={
              conflict === 'email'
                ? t('clients.form.emailTaken')
                : touched && !emailOk(form.email)
                  ? t('clients.form.emailInvalid')
                  : null
            }
            editable={!locked}
          />
          <Text tone="muted">{t('clients.form.emailHint')}</Text>
        </View>
      </View>
    </Screen>
  );
}

export default function NewClientRoute() {
  return (
    <RequireRoute path="/clients" action="project.create">
      <NewClient />
    </RequireRoute>
  );
}

const styles = StyleSheet.create({ form: { gap: space[4] }, group: { gap: space[2] } });
