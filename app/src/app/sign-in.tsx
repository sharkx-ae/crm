import { Redirect, useRouter } from 'expo-router';
import { type ComponentRef, useRef, useState } from 'react';
import { Pressable, type TextInput, View } from 'react-native';
import { StyleSheet } from 'react-native';
import { YanLogo } from '../components/brand/yan-logo.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { getEnv } from '../lib/env.ts';
import { t } from '../lib/i18n/index.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { signInError } from '../lib/session/auth-errors.ts';
import { useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

const looksLikeEmail = (v: string) => /^\S+@\S+\.\S+$/.test(v);

// The password step of the sign-in (M2): the same service as the web, so the same limits and the same one answer for a
// wrong password and an unknown email. A password manager can fill both fields.
export default function SignIn() {
  const router = useRouter();
  const { state, signIn, devSignIn } = useSession();
  const devBypass = getEnv().devBypass;
  const offline = useOffline();
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<{ field: 'email' | 'password' | 'form'; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  if (state.status === 'signedIn') return <Redirect href="/overview" />;
  if (state.status === 'code') return <Redirect href="/code" />;

  const submit = async () => {
    const address = email.trim();
    if (!looksLikeEmail(address))
      return setError({ field: 'email', text: t('auth.signIn.invalidEmail') });
    if (!password) return setError({ field: 'password', text: t('auth.signIn.missingPassword') });
    setError(null);
    setBusy(true);
    try {
      await signIn(address, password);
    } catch (e) {
      setError({ field: 'form', text: signInError(e) });
    } finally {
      setBusy(false);
    }
  };

  const dev = async (as: 'client' | 'staff') => {
    setError(null);
    setBusy(true);
    try {
      await devSignIn(as);
    } catch {
      setError({ field: 'form', text: t('auth.dev.failed') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      edges={['top', 'bottom']}
      footer={
        <>
          <Button
            variant="primary"
            label={busy ? t('auth.signIn.submitting') : t('auth.signIn.submit')}
            loading={busy}
            onPress={submit}
          />
          <Text variant="label" tone="muted" style={styles.center}>
            {t('common.poweredBy')}
          </Text>
        </>
      }
    >
      <View style={styles.logo}>
        <YanLogo width={200} label={t('common.appName')} />
      </View>
      {state.status === 'signedOut' && state.notice === 'expired' ? (
        <Notice text={t('auth.signIn.expired')} />
      ) : null}
      {offline ? <Notice icon="offline" text={t('auth.signIn.offline')} /> : null}
      <TextField
        label={t('auth.signIn.emailLabel')}
        value={email}
        onChangeText={setEmail}
        error={error?.field === 'email' ? error.text : null}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <TextField
        ref={passwordRef}
        label={t('auth.signIn.passwordLabel')}
        value={password}
        onChangeText={setPassword}
        error={error?.field === 'password' ? error.text : null}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      {error?.field === 'form' ? <Notice icon="alert" text={error.text} /> : null}
      {devBypass ? (
        <View style={styles.dev}>
          <Text variant="label" tone="muted">
            {t('auth.dev.note')}
          </Text>
          <Button label={t('auth.dev.client')} disabled={busy} onPress={() => dev('client')} />
          <Button label={t('auth.dev.staff')} disabled={busy} onPress={() => dev('staff')} />
        </View>
      ) : null}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={t('auth.signIn.forgot')}
        onPress={() => router.push('/forgot-password')}
        style={styles.link}
      >
        <Text tone="link">{t('auth.signIn.forgot')}</Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  logo: { alignItems: 'center', paddingVertical: space[6] },
  center: { textAlign: 'center' },
  dev: { gap: space[2], paddingTop: space[2] },
  link: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
});
