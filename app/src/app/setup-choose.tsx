import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ProjectGate } from '../components/integrations/project-gate.tsx';
import { SetupProblem } from '../components/integrations/setup-problem.tsx';
import { NotFoundScreen } from '../components/layout/not-found.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { OfflineNotice } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { Icon } from '../components/ui/icon.tsx';
import { SearchField } from '../components/ui/search-field.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { useToast } from '../components/ui/toast.tsx';
import type { Choice } from '../contracts/functions.ts';
import { integrationsStore } from '../lib/data/integrations-store.ts';
import { t } from '../lib/i18n/index.ts';
import {
  accountsIn,
  canSave,
  formsIn,
  formsSavedText,
  MAX_PICKED,
  needsSearch,
  overLimit,
  type SetupPlatform,
  savedForms,
  searchForms,
  setupPlatformOf,
  stageOf,
  stepLabel,
  type TwoPart,
  toggleAll,
  toggleForm,
  validCustomer,
  wordsOf,
} from '../lib/integrations/setup.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useOffline } from '../lib/net/use-offline.ts';
import { useSession } from '../lib/session/session-context.tsx';
import { colors, MIN_TARGET, radius, space } from '../theme/theme.ts';

// Step 1 and 2 of setting up a signed-in connection (M16 S3): the account (a Page, an ad account) and then its forms, or
// for Google the customer ID. Same rules as the web's wizard. A connection started on the web opens here at the step it
// reached; nothing is saved until the person presses the button.
export default function SetupChooseRoute() {
  const { platform: raw } = useLocalSearchParams<{ platform: string }>();
  const platform = setupPlatformOf(String(raw ?? ''));
  return (
    <RequireRoute path="/integrations">
      {platform ? (
        <ProjectGate>
          {(projectId) =>
            platform === 'google' ? (
              <Customer projectId={projectId} />
            ) : (
              <AccountThenForms projectId={projectId} platform={platform} />
            )
          }
        </ProjectGate>
      ) : (
        <NotFoundScreen />
      )}
    </RequireRoute>
  );
}

function Pick({
  label,
  selected,
  locked,
  radio,
  hint,
  onPress,
}: {
  label: string;
  selected: boolean;
  locked?: boolean;
  radio: boolean;
  hint?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={radio ? 'radio' : 'checkbox'}
      accessibilityLabel={hint ? `${label}. ${hint}` : label}
      accessibilityState={{ checked: selected, disabled: locked === true }}
      disabled={locked}
      onPress={onPress}
      style={[styles.pick, selected && styles.pickOn, locked && styles.pickLocked]}
    >
      <View style={styles.pickText}>
        <Text variant="bodyStrong" numberOfLines={3}>
          {label}
        </Text>
        {hint ? <Text tone="muted">{hint}</Text> : null}
      </View>
      {selected ? <Icon name="check" size={22} color={colors.accent} /> : null}
    </Pressable>
  );
}

function AccountThenForms({ projectId, platform }: { projectId: string; platform: TwoPart }) {
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const w = wordsOf(platform);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [stage, setStage] = useState<'account' | 'forms'>('account');
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{
    title: string;
    error: unknown;
    retry: () => void;
  } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // `afterAccount`: the account is saved, so what is loaded is its forms (a failure then is about forms).
  const load = useCallback(
    async (afterAccount: boolean) => {
      setProblem(null);
      setChoices(null);
      try {
        const res = await api.integrationChoices(projectId, platform);
        if (!alive.current) return;
        setChoices(res.choices);
        setStage(stageOf(res));
        setPicked(savedForms(res.choices));
      } catch (error) {
        if (!alive.current) return;
        setChoices([]);
        setProblem({
          title: afterAccount ? w.loadForms : w.loadFirst,
          error,
          retry: () => void load(afterAccount),
        });
      }
    },
    [api, projectId, platform, w.loadForms, w.loadFirst],
  );
  useEffect(() => {
    void load(false);
  }, [load]);

  const single = stage === 'account';
  const accounts = choices ? accountsIn(choices, platform) : [];
  const forms = choices ? formsIn(choices) : [];
  const shown = single ? accounts : searchForms(forms, query);
  const step = stepLabel(platform, single ? 'account' : 'forms');

  const save = async () => {
    if (busy || !canSave(picked)) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.saveIntegrationChoices(projectId, platform, picked);
      integrationsStore.bump(); // the card shows the new account or forms
      if (!alive.current) return;
      if (single) {
        toast(w.saved);
        await load(true); // a saved account reveals its forms
      } else {
        toast(formsSavedText(picked.length));
        router.push({ pathname: '/setup-fields', params: { platform } });
      }
    } catch (error) {
      if (alive.current)
        setProblem({ title: single ? w.saveFirst : w.saveForms, error, retry: () => void save() });
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const everyPicked = forms.length > 0 && forms.every((f) => picked.includes(f.id));
  const footer =
    choices && shown.length + (single ? 0 : forms.length) > 0 ? (
      <>
        <Button
          variant="primary"
          label={
            busy
              ? t('integrations.snippet.saving')
              : single
                ? w.connect
                : t('integrations.source.saveContinue')
          }
          disabled={offline || busy || !canSave(picked)}
          accessibilityHint={
            picked.length === 0 ? (single ? w.need : t('integrations.source.needForm')) : undefined
          }
          onPress={() => void save()}
        />
        {single ? null : (
          <Button
            label={t('integrations.source.skip')}
            disabled={busy}
            onPress={() => router.push({ pathname: '/setup-fields', params: { platform } })}
          />
        )}
      </>
    ) : undefined;

  return (
    <Screen edges={['bottom']} header={offline ? <OfflineNotice /> : undefined} footer={footer}>
      <Stack.Screen
        options={{
          title: t(single ? 'integrations.setup.name.account' : 'integrations.setup.name.forms'),
        }}
      />
      <Text tone="muted">{step}</Text>
      {choices === null ? (
        <>
          <LoadingState rows={3} />
          <Text tone="muted">{w.loading}</Text>
        </>
      ) : null}
      {problem ? (
        <SetupProblem title={problem.title} error={problem.error} onRetry={problem.retry} />
      ) : null}
      {choices && !problem ? (
        <>
          {overLimit(picked) ? (
            <Notice icon="alert" text={t('integrations.source.tooMany', { max: MAX_PICKED })} />
          ) : null}
          <Text variant="section">{single ? w.heading : t('integrations.source.forms')}</Text>
          {single || !accounts[0] ? null : <Text tone="muted">{w.from(accounts[0].label)}</Text>}
          {single ? null : <Text tone="muted">{t('integrations.source.pageLocked')}</Text>}
          {shown.length === 0 && (single || forms.length === 0) ? (
            <EmptyState
              icon="inbox"
              title={single ? w.none : w.noForms}
              body={single ? w.noneHint : w.noFormsHint}
              actionLabel={t('integrations.source.checkAgain')}
              onAction={() => void load(!single)}
            />
          ) : null}
          {!single && forms.length > 0 ? (
            <>
              {needsSearch(forms) ? (
                <SearchField
                  value={query}
                  onChangeText={setQuery}
                  placeholder={t('integrations.setup.search')}
                />
              ) : null}
              <View style={styles.bar}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('integrations.source.selectAll', { n: forms.length })}
                  accessibilityState={{ selected: everyPicked }}
                  onPress={() => setPicked(toggleAll(picked, forms))}
                  style={styles.all}
                >
                  <Icon name={everyPicked ? 'check' : 'plus'} size={20} color={colors.link} />
                  <Text>{t('integrations.source.selectAll', { n: forms.length })}</Text>
                </Pressable>
                <Text tone="muted" accessibilityLiveRegion="polite">
                  {t('integrations.source.selected', { n: picked.length, total: forms.length })}
                </Text>
              </View>
              {shown.length === 0 ? (
                <Text tone="muted">{t('integrations.setup.noMatch')}</Text>
              ) : null}
            </>
          ) : null}
          <View style={styles.list}>
            {shown.map((c) => (
              <Pick
                key={c.id}
                label={c.label}
                radio={single}
                selected={picked.includes(c.id)}
                // A form that is already connected stays ticked: this step only adds forms, it never takes one away.
                locked={!single && c.saved === true}
                hint={!single && c.saved ? t('integrations.source.alreadyConnected') : undefined}
                onPress={() => setPicked(single ? [c.id] : toggleForm(picked, c))}
              />
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

// Google has no pick-list: the 10-digit customer ID, then the link and the key on the next screen.
function Customer({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const platform: SetupPlatform = 'google';
  const [customer, setCustomer] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ error: unknown } | null>(null);
  const valid = validCustomer(customer);
  const empty = customer.trim() === '';
  const fieldError = touched && !empty && !valid ? t('integrations.reason.invalid_customer') : null;

  const save = async () => {
    if (busy || !valid) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.saveIntegrationChoices(projectId, platform, [customer.trim()]);
      integrationsStore.bump();
      toast(t('integrations.source.google.customerSaved'));
      router.push({ pathname: '/setup-webhook', params: { platform } });
    } catch (error) {
      setProblem({ error });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      edges={['bottom']}
      header={offline ? <OfflineNotice /> : undefined}
      footer={
        <>
          <Button
            variant="primary"
            label={busy ? t('integrations.snippet.saving') : t('integrations.source.saveContinue')}
            disabled={offline || busy || !valid}
            onPress={() => void save()}
          />
          <Button
            label={t('integrations.source.skip')}
            disabled={busy}
            onPress={() => router.push({ pathname: '/setup-webhook', params: { platform } })}
          />
        </>
      }
    >
      <Stack.Screen options={{ title: t('integrations.setup.name.customer') }} />
      <Text tone="muted">{stepLabel(platform, 'customer')}</Text>
      <TextField
        label={t('integrations.source.google.customer')}
        value={customer}
        onChangeText={(v) => setCustomer(v)}
        onBlur={() => setTouched(true)}
        placeholder={t('integrations.setup.customerPlaceholder')}
        keyboardType="number-pad"
        autoCorrect={false}
        error={fieldError}
        editable={!busy}
      />
      <Text tone="muted">{t('integrations.source.google.customerHint')}</Text>
      {valid || fieldError ? null : (
        <Text tone="muted">
          {t(
            empty
              ? 'integrations.source.google.needCustomer'
              : 'integrations.source.google.needTenDigits',
          )}
        </Text>
      )}
      {problem ? (
        <SetupProblem
          title={t('integrations.source.error.saveCustomer')}
          error={problem.error}
          onRetry={() => void save()}
        />
      ) : null}
      {offline ? <Notice icon="offline" text={t('integrations.offlineReason')} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[2] },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  all: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: MIN_TARGET },
  pick: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    paddingHorizontal: space[4],
    paddingVertical: space[3],
  },
  pickOn: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  pickLocked: { opacity: 0.8 },
  pickText: { flex: 1, gap: 2 },
});
