import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SetupGate } from '../components/integrations/setup-gate.tsx';
import { SetupProblem, SignInAgain } from '../components/integrations/setup-problem.tsx';
import { StepHead } from '../components/integrations/step-head.tsx';
import { NotFoundScreen } from '../components/layout/not-found.tsx';
import { ProjectTitle } from '../components/layout/project-title.tsx';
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
import { isSessionOver } from '../lib/api/error.ts';
import { integrationsStore } from '../lib/data/integrations-store.ts';
import { t } from '../lib/i18n/index.ts';
import {
  accountConnected,
  accountsIn,
  answerLost,
  type ChooseStage,
  canSave,
  choiceDirty,
  connectedMeanwhile,
  customerDigits,
  formsIn,
  formsSavedText,
  isGone,
  MAX_PICKED,
  markSaved,
  needsSearch,
  newlyPicked,
  overLimit,
  problemDetail,
  type SetupPlatform,
  savedForms,
  searchForms,
  setupPlatformOf,
  stageOf,
  type TwoPart,
  toggleAll,
  toggleForm,
  validCustomer,
  wordsOf,
} from '../lib/integrations/setup.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useLeaveGuard } from '../lib/nav/use-leave-guard.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useSession } from '../lib/session/session-context.tsx';
import { layout, MIN_TARGET, radius, space } from '../theme/theme.ts';
import { themed, useTheme } from '../theme/theme-context.tsx';

// Step 1 and 2 of setting up a signed-in connection (M16 S3): the account (a Page, an ad account) and then its forms, or
// for Google the customer ID. Same rules as the web's wizard. A connection started on the web opens here at the step it
// reached; nothing is saved until the person presses the button.
export default function SetupChooseRoute() {
  const {
    platform: raw,
    projectId: wanted,
    step,
    first,
  } = useLocalSearchParams<{
    platform: string;
    projectId?: string;
    /** 'forms' when the account is saved already (the connector screen knows it). */
    step?: string;
    /** '1' in a first setup: its last step says that the platform is connected. */
    first?: string;
  }>();
  const platform = setupPlatformOf(String(raw ?? ''));
  return (
    <RequireRoute path="/integrations">
      {platform ? (
        <SetupGate wanted={wanted}>
          {(projectId) =>
            platform === 'google' ? (
              <Customer projectId={projectId} first={first} />
            ) : (
              <AccountThenForms
                projectId={projectId}
                platform={platform}
                accountSaved={step === 'forms'}
                first={first}
              />
            )
          }
        </SetupGate>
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
  const { colors } = useTheme();
  const styles = useStyles();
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

type SaveProblem = { title: string; error: unknown };

function AccountThenForms({
  projectId,
  platform,
  accountSaved,
  first,
}: {
  projectId: string;
  platform: TwoPart;
  accountSaved: boolean;
  first?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const w = wordsOf(platform);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [stage, setStage] = useState<ChooseStage>(accountSaved ? 'forms' : 'account');
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadProblem, setLoadProblem] = useState<{
    title: string;
    error: unknown;
    retry: () => void;
  } | null>(null);
  const [saveProblem, setSaveProblem] = useState<SaveProblem | null>(null);
  // Two taps in one frame both see `busy` false; this one is already true for the second.
  const saving = useRef(false);
  const latest = useRef(0);
  useLeaveGuard(choices !== null && choiceDirty(choices, picked));

  const show = useCallback(
    (res: { choices: Choice[]; stage?: ChooseStage | undefined }, afterAccount: boolean) => {
      setChoices(res.choices);
      setStage(stageOf(res, afterAccount));
      setPicked(savedForms(res.choices));
    },
    [],
  );

  const isConnected = useCallback(
    async () =>
      (await api.integrations(projectId)).cards.some(
        (c) => c.platform === platform && c.status !== 'not_connected',
      ),
    [api, projectId, platform],
  );

  // `afterAccount`: the account is saved, so what is loaded is its forms (a failure then is about forms).
  const load = useCallback(
    async (afterAccount: boolean) => {
      latest.current += 1;
      const mine = latest.current;
      setLoadProblem(null);
      setSaveProblem(null);
      setChoices(null);
      setPicked([]); // what was picked is saved or is about the old list: it does not hold the person back
      if (afterAccount) setStage('forms');
      try {
        const res = await api.integrationChoices(projectId, platform);
        // Somebody else may have connected the account since the connector screen was drawn.
        const connected = afterAccount || (await accountConnected(res, isConnected));
        if (mine !== latest.current) return;
        if (connected && !afterAccount) integrationsStore.bump(); // the card does not show it yet
        show(res, connected);
      } catch (error) {
        if (mine !== latest.current || isSessionOver(error)) return;
        setChoices([]);
        setLoadProblem({
          title: afterAccount ? w.loadForms : w.loadFirst,
          error,
          retry: () => void load(afterAccount),
        });
      }
    },
    [api, projectId, platform, show, isConnected, w.loadForms, w.loadFirst],
  );
  useEffect(() => {
    void load(accountSaved);
  }, [load, accountSaved]);

  const single = stage === 'account';
  const accounts = choices ? accountsIn(choices, platform) : [];
  const forms = choices ? formsIn(choices) : [];
  const shown = single ? accounts : searchForms(forms, query);

  const toFields = () =>
    router.push({
      pathname: '/setup-fields',
      params: { platform, projectId, ...(first ? { first } : {}) },
    });

  const fresh = newlyPicked(choices ?? [], picked);
  const save = async () => {
    if (saving.current || offline || !canSave(picked, fresh)) return;
    if (fresh.length === 0) return toFields(); // every ticked form is connected already: there is nothing to save
    saving.current = true;
    const sent = [...fresh];
    setBusy(true);
    setSaveProblem(null);
    try {
      await api.saveIntegrationChoices(projectId, platform, sent);
      integrationsStore.bump(); // the card shows the new account or forms
      toast(single ? w.saved : formsSavedText(sent.length));
      if (!stillOpen()) return;
      if (single) {
        await load(true); // a saved account reveals its forms
      } else {
        setChoices((now) => now && markSaved(now, sent));
        toFields();
      }
    } catch (error) {
      if (isSessionOver(error)) return; // the session changed meanwhile: nothing to tell
      if (answerLost(error)) integrationsStore.bump(); // it may have been saved: the card asks
      const title = single ? w.saveFirst : w.saveForms;
      if (stillOpen() && !isGone(error)) {
        setSaveProblem({ title, error });
        return;
      }
      toast(`${title} ${problemDetail(error)}`, 'error');
      if (!isGone(error)) return;
      integrationsStore.bump();
      if (stillOpen()) router.dismissTo(connector(platform, projectId));
    } finally {
      saving.current = false;
      if (stillOpen()) setBusy(false);
    }
  };

  // After "connect this account" went wrong it may be connected all the same, and then sending it again is refused. So look
  // first, whichever button is pressed.
  const submit = async () => {
    if (!single || !saveProblem) return save();
    if (saving.current || offline) return;
    saving.current = true;
    setBusy(true);
    let again = false;
    try {
      const res = await connectedMeanwhile({
        choices: () => api.integrationChoices(projectId, platform),
        isConnected,
      });
      if (!stillOpen()) return;
      if (res) {
        setSaveProblem(null);
        integrationsStore.bump();
        show(res, true);
      } else again = true;
    } catch (error) {
      if (!isSessionOver(error) && stillOpen()) setSaveProblem({ ...saveProblem, error });
    } finally {
      saving.current = false;
      if (stillOpen()) setBusy(false);
    }
    if (again) await save();
  };

  const everyPicked = forms.length > 0 && forms.every((f) => picked.includes(f.id));
  const footer =
    choices && shown.length + (single ? 0 : forms.length) > 0 ? (
      <>
        {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
        {picked.length === 0 ? (
          <Text tone="muted">{single ? w.need : t('integrations.source.needForm')}</Text>
        ) : null}
        <Button
          variant="primary"
          label={
            busy
              ? t('integrations.snippet.saving')
              : single
                ? w.connect
                : t('integrations.source.saveContinue')
          }
          disabled={offline || busy || !canSave(picked, fresh)}
          onPress={() => void submit()}
        />
        {single ? null : (
          <Button
            label={t('integrations.source.skip')}
            disabled={busy}
            onPress={() => {
              setPicked(savedForms(choices)); // skipped: the new ticks are let go
              toFields();
            }}
          />
        )}
      </>
    ) : undefined;

  return (
    <Screen edges={['bottom']} header={offline ? <OfflineNotice /> : undefined} footer={footer}>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <ProjectTitle
              title={t(
                single ? 'integrations.setup.name.account' : 'integrations.setup.name.forms',
              )}
            />
          ),
        }}
      />
      <StepHead platform={platform} step={single ? 'account' : 'forms'} />
      {choices === null ? (
        <>
          <LoadingState rows={3} />
          <Text tone="muted">{single ? w.loading : t('integrations.source.loadingForms')}</Text>
        </>
      ) : null}
      {loadProblem ? (
        <SetupProblem
          platform={platform}
          projectId={projectId}
          title={loadProblem.title}
          error={loadProblem.error}
          onRetry={loadProblem.retry}
        />
      ) : null}
      {saveProblem ? (
        <SetupProblem
          platform={platform}
          projectId={projectId}
          title={saveProblem.title}
          error={saveProblem.error}
          onRetry={() => void submit()}
        />
      ) : null}
      {choices && !loadProblem ? (
        <>
          {overLimit(fresh) ? (
            <Notice icon="alert" text={t('integrations.source.tooMany', { max: MAX_PICKED })} />
          ) : null}
          <Text variant="section">{single ? w.heading : t('integrations.source.forms')}</Text>
          {single || !accounts[0] ? null : <Text tone="muted">{w.from(accounts[0].label)}</Text>}
          {single || platform !== 'meta' ? null : (
            <Text tone="muted">{t('integrations.source.pageLocked')}</Text>
          )}
          {shown.length === 0 && (single || forms.length === 0) ? (
            <EmptyState
              icon="inbox"
              title={single ? w.none : w.noForms}
              body={single ? `${w.noneHint} ${t('integrations.setup.signInAgain')}` : w.noFormsHint}
              actionLabel={t('integrations.source.checkAgain')}
              onAction={() => void load(!single)}
            />
          ) : null}
          {shown.length === 0 && single ? (
            <SignInAgain platform={platform} projectId={projectId} />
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
                  disabled={busy}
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
                onPress={() => {
                  if (!busy) setPicked(single ? [c.id] : toggleForm(picked, c));
                }}
              />
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

// Google has no pick-list: the 10-digit customer ID, then the link and the key on the next screen.
function Customer({ projectId, first }: { projectId: string; first?: string }) {
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const platform: SetupPlatform = 'google';
  const [customer, setCustomer] = useState('');
  const [saved, setSaved] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ error: unknown } | null>(null);
  const saving = useRef(false);
  useLeaveGuard(customer.trim() !== saved);
  const valid = validCustomer(customer);
  const empty = customer.trim() === '';
  const fieldError = touched && !empty && !valid ? t('integrations.reason.invalid_customer') : null;
  const toWebhook = () =>
    router.push({
      pathname: '/setup-webhook',
      params: { platform, projectId, ...(first ? { first } : {}) },
    });

  const save = async () => {
    if (saving.current || offline || !valid) return;
    saving.current = true;
    const sent = customer.trim();
    setBusy(true);
    setProblem(null);
    try {
      await api.saveIntegrationChoices(projectId, platform, [customerDigits(sent)]);
      integrationsStore.bump();
      toast(t('integrations.source.google.customerSaved'));
      if (!stillOpen()) return;
      setSaved(sent);
      toWebhook();
    } catch (error) {
      if (isSessionOver(error)) return;
      const title = t('integrations.source.error.saveCustomer');
      if (stillOpen() && !isGone(error)) {
        setProblem({ error });
        return;
      }
      toast(`${title} ${problemDetail(error)}`, 'error');
      if (!isGone(error)) return;
      integrationsStore.bump();
      if (stillOpen()) router.dismissTo(connector(platform, projectId));
    } finally {
      saving.current = false;
      if (stillOpen()) setBusy(false);
    }
  };

  return (
    <Screen
      edges={['bottom']}
      header={offline ? <OfflineNotice /> : undefined}
      footer={
        <>
          {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
          <Button
            variant="primary"
            label={busy ? t('integrations.snippet.saving') : t('integrations.source.saveContinue')}
            disabled={offline || busy || !valid}
            onPress={() => void save()}
          />
          <Button
            label={t('integrations.source.skip')}
            disabled={busy}
            onPress={() => {
              setCustomer(saved); // skipped: what was typed is let go
              toWebhook();
            }}
          />
        </>
      }
    >
      <Stack.Screen
        options={{
          headerTitle: () => <ProjectTitle title={t('integrations.setup.name.customer')} />,
        }}
      />
      <StepHead platform={platform} step="customer" />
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
          platform={platform}
          projectId={projectId}
          title={t('integrations.source.error.saveCustomer')}
          error={problem.error}
          onRetry={() => void save()}
        />
      ) : null}
    </Screen>
  );
}

const connector = (platform: SetupPlatform, projectId: string) =>
  ({ pathname: '/integrations/[platform]', params: { platform, projectId } }) as const;

const useStyles = themed((colors) =>
  StyleSheet.create({
    list: { gap: space[2] },
    bar: {
      flexDirection: 'row',
      flexWrap: 'wrap', // at large text the count goes under "Select all" instead of leaving the screen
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
    pickText: { flex: 1, gap: layout.line },
  }),
);
