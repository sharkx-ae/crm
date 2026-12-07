'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import type { Choice } from '../../contracts/functions.ts';
import type { GoogleWebhookResponse, LeadFormsResponse } from '../../contracts/hub.ts';
import { type MappingTarget, mappingTarget } from '../../contracts/leads.ts';
import type { ActionError } from '../../lib/action.ts';
import {
  listChoices,
  listConnectedForms,
  readGoogleWebhook,
  saveChoices,
} from '../../lib/actions/hub.ts';
import { saveFormMapping } from '../../lib/actions/leads.ts';
import { cx } from '../../lib/cx.ts';
import type { OauthPlatform } from '../../lib/oauth-cookie.ts';
import { MappingStep } from '../mapping/mapping-step.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Icon } from '../ui/icons.tsx';
import { Input } from '../ui/input.tsx';
import { useToast } from '../ui/toast.tsx';

// F5 (Meta), F6 (Google) and F9a (TikTok): the steps the generic wizard renders for these platforms.
// Sign in → choose (an account and its forms, or the Ads customer id plus the webhook link) → check the fields.

export type LeadSource = OauthPlatform;
/** The platforms whose choose step has two parts: first the account (a Meta Page, a TikTok ad account), then its forms. */
type TwoPart = Exclude<LeadSource, 'google'>;
/** Meta's and TikTok's choose step has two parts. The wizard shows them as two stages. */
export type MetaStage = 'page' | 'forms';
export const LEAD_SOURCE_STEPS = [
  { kind: 'oauth', labelKey: 'wizard.step.oauth' },
  { kind: 'select', labelKey: 'wizard.step.select' },
  { kind: 'mapping', labelKey: 'wizard.step.mapping' },
] as const;

type OnError = (error: ActionError) => void;

/** The wizard passes fresh callbacks every render; effects keep the latest one without re-running. */
function useLatest<T>(value: T): { current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** What went wrong, in the person's words: the step's own title, the platform's reason when it gave one, and a retry. */
type Problem = { title: string; detail: string | null; retry: () => void };

/** The plain reason an api error carries (`details.reason`), when the catalog has words for it. */
function useReason() {
  const t = useTranslations('integrations');
  return (error: ActionError): string | null => {
    const reason = error.details?.reason;
    return typeof reason === 'string' && t.has(`reason.${reason}`) ? t(`reason.${reason}`) : null;
  };
}

function ProblemNote({ problem }: { problem: Problem }) {
  const t = useTranslations('integrations');
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-card border border-sx-bad/30 bg-sx-red-soft px-4 py-3 text-sx-black"
    >
      <div className="flex items-start gap-3">
        <Icon name="alert" className="mt-0.5 flex-none text-sx-bad" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-label">{problem.title}</p>
          <p className="text-label">{problem.detail ?? t('source.error.generic')}</p>
        </div>
      </div>
      <Button size="sm" icon="refresh" onClick={problem.retry}>
        {t('source.retry')}
      </Button>
    </div>
  );
}

function Loading({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 py-6 text-sx-muted">
      <Icon name="refresh" size="sm" className="animate-spin" />
      {children}
    </p>
  );
}

/** Why the primary button is off, in plain words, tied to the button for screen readers. */
function WhyOff({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="text-label text-sx-muted">
      {children}
    </p>
  );
}

/** Sends the browser to the platform's own sign-in. The url carries a signed, 10-minute state; nothing is stored here. */
export function LeadSourceOauth({
  platform,
  oauthUrl,
}: {
  platform: LeadSource;
  oauthUrl: string | undefined;
}) {
  const t = useTranslations('integrations');
  const why = useId();
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sx-muted">{t(`source.oauth.${platform}`)}</p>
      <Button
        variant="primary"
        disabled={!oauthUrl}
        aria-describedby={oauthUrl ? undefined : why}
        onClick={() => {
          if (oauthUrl) window.location.assign(oauthUrl);
        }}
      >
        {t('source.oauth.button', { platform: t(`platform.${platform}`) })}
      </Button>
      {oauthUrl ? null : <WhyOff id={why}>{t('source.oauth.expired')}</WhyOff>}
    </div>
  );
}

export function LeadSourceSelect({
  projectId,
  platform,
  onError,
  onDone,
  onSaved,
  onStage,
}: {
  projectId: string;
  platform: LeadSource;
  onError: OnError;
  onDone: () => void;
  /** Called after every successful save, so the page behind the dialog can show the new state at once. */
  onSaved?: () => void;
  /** Meta and TikTok: which part of the choose step is showing (the wizard's stage indicator follows it). */
  onStage?: (stage: MetaStage) => void;
}) {
  return platform === 'google' ? (
    <GoogleSelect projectId={projectId} onError={onError} onDone={onDone} onSaved={onSaved} />
  ) : (
    <AccountThenForms
      projectId={projectId}
      platform={platform}
      onDone={onDone}
      onSaved={onSaved}
      onStage={onStage}
    />
  );
}

/** The words of an "ad account, then forms" platform (TikTok, LinkedIn, Snapchat): its own block under `source.<platform>`. */
const accountWords = <P extends 'tiktok' | 'linkedin' | 'snapchat'>(p: P) =>
  ({
    kind: 'account',
    heading: `source.${p}.accounts`,
    none: `source.${p}.noAccounts`,
    noneHint: `source.${p}.noAccountsHint`,
    loading: `source.${p}.loadingAccounts`,
    saved: `source.${p}.accountSaved`,
    connect: `source.${p}.connectAccount`,
    need: `source.${p}.needAccount`,
    from: `source.${p}.onAccount`,
    noForms: `source.${p}.noForms`,
    noFormsHint: `source.${p}.noFormsHint`,
    loadFirst: `source.${p}.error.loadAccounts`,
    loadForms: `source.${p}.error.loadForms`,
    saveFirst: `source.${p}.error.saveAccount`,
    saveForms: `source.${p}.error.saveForms`,
  }) as const;

/**
 * The words of the two-part choose step, by platform. Meta's are the original keys (unchanged); TikTok has its own under
 * `source.tiktok`. `kind` is what the api calls the first list (`page` for Meta, `account` for a TikTok ad account).
 */
const WORDS = {
  meta: {
    kind: 'page',
    heading: 'source.pages',
    none: 'source.noPages',
    noneHint: 'source.noPagesHint',
    loading: 'source.loadingPages',
    saved: 'source.pageSaved',
    connect: 'source.connectPage',
    need: 'source.needPage',
    from: 'source.onPage',
    noForms: 'source.noForms',
    noFormsHint: 'source.noFormsHint',
    loadFirst: 'source.error.loadPages',
    loadForms: 'source.error.loadForms',
    saveFirst: 'source.error.savePage',
    saveForms: 'source.error.saveForms',
  },
  tiktok: accountWords('tiktok'),
  linkedin: accountWords('linkedin'),
  snapchat: accountWords('snapchat'),
} as const satisfies Record<TwoPart, Record<string, string>>;

function AccountThenForms({
  projectId,
  platform,
  onDone,
  onSaved,
  onStage,
}: {
  projectId: string;
  platform: TwoPart;
  onDone: () => void;
  onSaved: (() => void) | undefined;
  onStage: ((stage: MetaStage) => void) | undefined;
}) {
  const t = useTranslations('integrations');
  const reason = useReason();
  const { toast } = useToast();
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [pageSaved, setPageSaved] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const stageOf = useLatest(onStage);
  const words = useLatest({ t, reason });
  const w = WORDS[platform];
  const why = useId();
  const allBox = useRef<HTMLInputElement>(null);

  // `afterPage`: the Page is saved, so what is being loaded is its forms (a failure then is about forms, not Pages).
  const load = useCallback(
    async (afterPage: boolean) => {
      setProblem(null);
      setChoices(null);
      const res = await listChoices({ projectId, platform });
      if (!res.ok) {
        const { t: tr, reason: why } = words.current;
        setChoices([]);
        setProblem({
          title: tr(afterPage ? w.loadForms : w.loadFirst),
          detail: why(res.error),
          retry: () => void load(afterPage),
        });
        return;
      }
      setChoices(res.data.choices);
      setPicked([]);
    },
    [projectId, platform, w, words],
  );
  useEffect(() => {
    void load(false);
  }, [load]);

  const forms = (choices ?? []).filter((c) => c.kind === 'form');
  const pages = (choices ?? []).filter((c) => c.kind === w.kind);
  // Before a Page is chosen the api returns only Pages; after, the Page together with its forms.
  const single = !pageSaved && forms.length === 0;
  const stage: MetaStage = single ? 'page' : 'forms';
  useEffect(() => {
    if (choices) stageOf.current?.(stage);
  }, [choices, stage, stageOf]);

  const list = single ? pages : forms;
  const everyPicked = list.length > 0 && picked.length === list.length;
  useEffect(() => {
    if (allBox.current) allBox.current.indeterminate = picked.length > 0 && !everyPicked;
  }, [picked, everyPicked]);

  if (!choices) {
    return <Loading>{t(pageSaved ? 'source.loadingForms' : w.loading)}</Loading>;
  }
  if (problem) return <ProblemNote problem={problem} />;

  const save = () => {
    setBusy(true);
    setProblem(null);
    void saveChoices({ projectId, platform, ids: picked }).then(async (res) => {
      setBusy(false);
      if (!res.ok) {
        setProblem({
          title: t(single ? w.saveFirst : w.saveForms),
          detail: reason(res.error),
          retry: save,
        });
        return;
      }
      onSaved?.();
      // A saved Page reveals its forms; saved forms move on to the fields.
      if (single) {
        toast(t(w.saved));
        setPageSaved(true);
        await load(true);
      } else {
        toast(t('source.formsSaved', { n: picked.length }));
        onDone();
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="font-label text-sx-black">{t(single ? w.heading : 'source.forms')}</p>
        {single || !pages[0] ? null : (
          <p className="text-label text-sx-muted">
            {t.rich(w.from, {
              page: pages[0].label,
              b: (chunks) => <UserText>{chunks}</UserText>,
            })}
          </p>
        )}
      </div>
      {list.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-card bg-sx-shell px-4 py-4">
          <p className="text-sx-black">{t(single ? w.none : w.noForms)}</p>
          <p className="text-label text-sx-muted">{t(single ? w.noneHint : w.noFormsHint)}</p>
          <Button size="sm" icon="refresh" onClick={() => void load(!single)}>
            {t('source.checkAgain')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {single ? null : (
            <div className="flex min-h-9 items-center justify-between gap-3">
              <label className="flex cursor-pointer items-center gap-3 font-label text-sx-black">
                <input
                  ref={allBox}
                  type="checkbox"
                  className="size-4 accent-sx-red"
                  checked={everyPicked}
                  onChange={() => setPicked(everyPicked ? [] : list.map((c) => c.id))}
                />
                {t('source.selectAll', { n: list.length })}
              </label>
              <p aria-live="polite" className="text-label text-sx-muted tabular-nums">
                {t('source.selected', { n: picked.length, total: list.length })}
              </p>
            </div>
          )}
          <ul className="m-0 flex max-h-72 list-none flex-col overflow-y-auto overscroll-contain rounded-card border border-sx-border p-0">
            {list.map((c) => (
              <li key={c.id} className="border-sx-border border-b last:border-b-0">
                <label
                  className={cx(
                    'flex min-h-11 cursor-pointer items-start gap-3 px-3 py-2.5 text-sx-black hover:bg-sx-shell',
                    picked.includes(c.id) && 'bg-sx-red-soft hover:bg-sx-red-soft',
                  )}
                >
                  <input
                    type={single ? 'radio' : 'checkbox'}
                    name={`${platform}-choice`}
                    className="mt-0.5 size-4 flex-none accent-sx-red"
                    checked={picked.includes(c.id)}
                    onChange={(e) =>
                      setPicked((p) =>
                        single
                          ? [c.id]
                          : e.target.checked
                            ? [...p, c.id]
                            : p.filter((x) => x !== c.id),
                      )
                    }
                  />
                  <span className="min-w-0 break-words">
                    <UserText>{c.label}</UserText>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {list.length > 0 && picked.length === 0 ? (
            <WhyOff id={why}>{t(single ? w.need : 'source.needForm')}</WhyOff>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-3">
          {single ? null : (
            <Button variant="secondary" onClick={onDone}>
              {t('source.skip')}
            </Button>
          )}
          <Button
            variant="primary"
            loading={busy}
            disabled={picked.length === 0}
            aria-describedby={picked.length === 0 ? why : undefined}
            onClick={save}
          >
            {t(single ? w.connect : 'source.saveContinue')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** A Google Ads customer id is 10 digits, shown with or without dashes (123-456-7890). */
const validCustomer = (value: string) => /^\d{10}$/.test(value.replace(/[\s-]/g, ''));

function GoogleSelect({
  projectId,
  onDone,
  onSaved,
}: {
  projectId: string;
  onError: OnError;
  onDone: () => void;
  onSaved: (() => void) | undefined;
}) {
  const t = useTranslations('integrations');
  const reason = useReason();
  const { toast } = useToast();
  const [info, setInfo] = useState<GoogleWebhookResponse | null>(null);
  const [customer, setCustomer] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [webhookProblem, setWebhookProblem] = useState<Problem | null>(null);
  const words = useLatest(t);
  const why = useId();

  const loadWebhook = useCallback(() => {
    setWebhookProblem(null);
    void readGoogleWebhook({ projectId }).then((res) => {
      if (res.ok) setInfo(res.data);
      else
        setWebhookProblem({
          title: words.current('source.error.loadWebhook'),
          detail: null,
          retry: loadWebhook,
        });
    });
  }, [projectId, words]);
  useEffect(() => {
    loadWebhook();
  }, [loadWebhook]);

  const copy = (value: string) => {
    void navigator.clipboard.writeText(value).then(() => toast(t('source.google.copied')));
  };
  const valid = validCustomer(customer);
  const empty = customer.trim() === '';
  // The field shows its own error once it has been left; the line beside Save then would only repeat it.
  const showFieldError = touched && !empty && !valid;

  const save = () => {
    setBusy(true);
    setProblem(null);
    void saveChoices({ projectId, platform: 'google', ids: [customer.trim()] }).then((res) => {
      setBusy(false);
      if (!res.ok) {
        setProblem({
          title: t('source.error.saveCustomer'),
          detail: reason(res.error),
          retry: save,
        });
        return;
      }
      toast(t('source.google.customerSaved'));
      onSaved?.();
      onDone();
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <Field
        label={t('source.google.customer')}
        hint={t('source.google.customerHint')}
        {...(showFieldError ? { error: t('reason.invalid_customer') } : {})}
      >
        <Input
          inputMode="numeric"
          dir="ltr"
          value={customer}
          onChange={(e) => setCustomer(e.target.value)}
          onBlur={() => setTouched(true)}
          placeholder="123-456-7890"
        />
      </Field>
      <section className="flex flex-col gap-3 rounded-card border border-sx-border bg-sx-page p-4">
        <p className="font-label text-sx-black">{t('source.google.webhookTitle')}</p>
        <p className="text-label text-sx-muted">{t('source.google.how')}</p>
        {webhookProblem ? (
          <ProblemNote problem={webhookProblem} />
        ) : info ? (
          (
            [
              ['url', info.url],
              ['key', info.key],
            ] as const
          ).map(([k, value]) => (
            <Field key={k} label={t(`source.google.${k}`)}>
              <div className="flex gap-2">
                <Input readOnly dir="ltr" value={value} />
                <Button variant="secondary" icon="copy" onClick={() => copy(value)}>
                  {t('source.google.copy')}
                </Button>
              </div>
            </Field>
          ))
        ) : (
          <Loading>{t('source.loadingWebhook')}</Loading>
        )}
      </section>
      {problem ? <ProblemNote problem={problem} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {valid || showFieldError ? null : (
            <WhyOff id={why}>
              {t(empty ? 'source.google.needCustomer' : 'source.google.needTenDigits')}
            </WhyOff>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={onDone}>
            {t('source.skip')}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!valid}
            aria-describedby={valid ? undefined : why}
            onClick={save}
          >
            {t('source.saveContinue')}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function LeadSourceMapping({
  projectId,
  platform,
  onDone,
  onSaved,
}: {
  projectId: string;
  platform: LeadSource;
  onError?: OnError;
  onDone: () => void;
  onSaved?: () => void;
}) {
  const t = useTranslations('integrations');
  const reason = useReason();
  const { toast } = useToast();
  const [forms, setForms] = useState<LeadFormsResponse['forms'] | null>(null);
  const [values, setValues] = useState<Record<string, Record<string, MappingTarget>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const words = useLatest({ t, reason });

  const load = useCallback(() => {
    setProblem(null);
    setForms(null);
    void listConnectedForms({ projectId, platform }).then((res) => {
      if (!res.ok) {
        const { t: tr, reason: why } = words.current;
        setForms([]);
        setProblem({ title: tr('source.error.loadFields'), detail: why(res.error), retry: load });
        return;
      }
      setForms(res.data.forms);
      setValues(
        Object.fromEntries(
          res.data.forms.map((f) => [
            f.id,
            Object.fromEntries(
              Object.entries(f.mapping).map(([k, v]) => [
                k,
                (mappingTarget.safeParse(v).success ? v : 'custom') as MappingTarget,
              ]),
            ),
          ]),
        ),
      );
    });
  }, [projectId, platform, words]);
  useEffect(() => {
    load();
  }, [load]);

  if (!forms) return <Loading>{t('source.loadingFields')}</Loading>;
  if (problem && forms.length === 0) return <ProblemNote problem={problem} />;
  if (forms.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p className="text-sx-muted">{t('source.mapping.none')}</p>
        <Button variant="primary" onClick={onDone}>
          {t('wizard.finish')}
        </Button>
      </div>
    );
  }

  const saveAll = async () => {
    setBusy(true);
    setProblem(null);
    // One save per form, in order; the first failure stops here and names the form.
    for (const f of forms) {
      const res = await saveFormMapping({ projectId, formId: f.id, mapping: values[f.id] ?? {} });
      if (!res.ok) {
        setBusy(false);
        setProblem({
          title: t('source.error.saveFields', { form: f.name }),
          detail: reason(res.error),
          retry: () => void saveAll(),
        });
        return;
      }
    }
    setBusy(false);
    toast(t('source.mapping.saved'));
    onSaved?.();
    onDone();
  };

  return (
    <div className="flex flex-col gap-6">
      {forms.map((f, i) => (
        <section key={f.id} className="flex flex-col gap-3">
          <p className="font-label text-sx-black">
            {forms.length > 1 ? (
              <span className="me-2 text-sx-muted tabular-nums">
                {t('source.mapping.formOf', { n: i + 1, total: forms.length })}
              </span>
            ) : null}
            <UserText>{f.name}</UserText>
          </p>
          <MappingStep
            questions={Object.keys(values[f.id] ?? {}).map((key) => ({ key }))}
            value={values[f.id] ?? {}}
            onChange={(next) => setValues((v) => ({ ...v, [f.id]: next }))}
            disabled={busy}
          />
        </section>
      ))}
      {problem ? <ProblemNote problem={problem} /> : null}
      <div className="flex justify-end">
        <Button variant="primary" loading={busy} onClick={() => void saveAll()}>
          {t('source.mapping.save')}
        </Button>
      </div>
    </div>
  );
}
