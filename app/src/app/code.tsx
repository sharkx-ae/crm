import { Redirect } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { AuthScreen } from '../components/layout/auth-screen.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Icon } from '../components/ui/icon.tsx';
import { Text } from '../components/ui/text.tsx';
import { clock, useCountdown } from '../lib/a11y/use-countdown.ts';
import { t } from '../lib/i18n/index.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { codeError } from '../lib/session/auth-errors.ts';
import { useSession } from '../lib/session/session-context.tsx';
import { fonts, MAX_FONT_SCALE, MIN_TARGET, radius, space } from '../theme/theme.ts';
import { themed, useTheme } from '../theme/theme-context.tsx';

const LENGTH = 6;
const RESEND_AFTER_S = 30;

// The emailed code (M2): six digits, one-time-code autofill, a numeric keypad, paste, a resend timer, and "Trust this
// device" with the web's wording. The boxes are drawn; one real input sits over them so autofill and paste work.
export default function Code() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { state, verifyCode, resendCode, signOut } = useSession();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const timer = useCountdown(RESEND_AFTER_S);
  const [code, setCode] = useState('');
  const [trust, setTrust] = useState(false);
  const [busy, setBusy] = useState(false);
  const [once] = useState(onceAtATime);
  const [onceResend] = useState(onceAtATime);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [needNew, setNeedNew] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => input.current?.focus(), 300);
    return () => clearTimeout(id);
  }, []);

  if (state.status === 'signedIn') return <Redirect href="/overview" />;
  if (state.status !== 'code') return <Redirect href="/sign-in" />;

  const submit = async (value: string) => {
    if (value.length !== LENGTH) return;
    setBusy(true);
    setMessage(null);
    try {
      await verifyCode(value, trust);
    } catch (e) {
      const { message: text, needNewCode } = codeError(e);
      setMessage({ text, failed: true });
      setNeedNew(needNewCode);
      setCode('');
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const onChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, LENGTH);
    setCode(digits);
    if (digits.length === LENGTH) void once(() => submit(digits)); // a pasted or autofilled code goes straight in
  };

  const resend = async () => {
    try {
      await resendCode();
      timer.restart();
      setNeedNew(false);
      setCode('');
      setMessage({ text: t('auth.code.resent'), failed: false });
    } catch (e) {
      setMessage({ text: codeError(e).message, failed: true });
    }
  };

  return (
    <AuthScreen
      title={t('auth.code.title')}
      subtitle={t('auth.code.body', { email: state.maskedEmail })}
    >
      <View style={styles.boxes}>
        {Array.from({ length: LENGTH }, (_, i) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: six fixed boxes
            key={i}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={[styles.box, i === Math.min(code.length, LENGTH - 1) && styles.current]}
          >
            <Text variant="numeral" style={styles.digit}>
              {code[i] ?? ''}
            </Text>
          </View>
        ))}
        <TextInput
          ref={input}
          value={code}
          onChangeText={onChange}
          accessibilityLabel={t('auth.code.codeLabel')}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={LENGTH}
          caretHidden
          selectionColor="transparent"
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={styles.hidden}
        />
      </View>
      {message ? <Notice icon={message.failed ? 'alert' : 'check'} text={message.text} /> : null}
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: trust }}
        accessibilityLabel={t('auth.code.trust')}
        onPress={() => setTrust((v) => !v)}
        style={styles.trust}
      >
        <View style={[styles.check, trust && styles.checked]}>
          {trust ? <Icon name="check" size={18} color={colors.onFill} /> : null}
        </View>
        <Text style={styles.trustText}>{t('auth.code.trust')}</Text>
      </Pressable>
      <Button
        variant="primary"
        label={busy ? t('auth.code.checking') : t('auth.code.submit')}
        loading={busy}
        disabled={code.length !== LENGTH}
        onPress={() => void once(() => submit(code))}
      />
      {timer.left > 0 && !needNew ? (
        <Text tone="muted">{t('auth.code.resendIn', { time: clock(timer.left) })}</Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => void onceResend(resend)}
          style={styles.resend}
        >
          <Text tone="link">{t('auth.code.resend')}</Text>
        </Pressable>
      )}
      <Button label={t('auth.code.startOver')} onPress={() => void signOut()} />
    </AuthScreen>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    boxes: { flexDirection: 'row', gap: space[2] },
    box: {
      flex: 1,
      height: 56,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      backgroundColor: colors.field,
    },
    current: { borderColor: colors.focus, borderWidth: 3 },
    digit: { fontSize: 26, lineHeight: 32 },
    // The real input covers the boxes and must never be seen: some Android phones draw typed or autofilled text in it
    // despite a transparent colour, over the first box. Not 0: iOS gives no touches to a view below 0.01.
    hidden: {
      ...StyleSheet.absoluteFill,
      opacity: 0.02,
      color: 'transparent',
      fontFamily: fonts.text,
      fontSize: 16,
    },
    trust: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: MIN_TARGET },
    trustText: { flex: 1 },
    check: {
      width: 28,
      height: 28,
      borderRadius: 8,
      borderWidth: 1.5,
      borderColor: colors.lineStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checked: { backgroundColor: colors.accent, borderColor: colors.accent },
    resend: { minHeight: MIN_TARGET, justifyContent: 'center', alignSelf: 'flex-start' },
  }),
);
