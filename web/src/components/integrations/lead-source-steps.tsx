'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { MappingStep } from '../mapping/mapping-step.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { useToast } from '../ui/toast.tsx';

// F5 (Meta) and F6 (Google): the three steps the generic wizard renders for these two platforms.
// Sign in → choose (a Page and its forms, or the Ads customer id plus the webhook link) → check the fields.

export type LeadSource = 'meta' | 'google';
export const LEAD_SOURCE_STEPS = [
  { kind: 'oauth', labelKey: 'wizard.step.oauth' },
  { kind: 'select', labelKey: 'wizard.step.select' },
  { kind: 'mapping', labelKey: 'wizard.step.mapping' },
] as const;

type OnError = (error: ActionError) => void;

/** The wizard passes a fresh error handler every render; effects keep the latest one without re-running. */
function useLatest(fn: OnError): { current: OnError } {
  const ref = useRef(fn);
  ref.current = fn;
  return ref;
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
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sx-muted">{t(`source.oauth.${platform}`)}</p>
      <Button
        variant="primary"
        disabled={!oauthUrl}
        onClick={() => {
          if (oauthUrl) window.location.assign(oauthUrl);
        }}
      >
        {t('source.oauth.button', { platform: t(`platform.${platform}`) })}
      </Button>
    </div>
  );
}

export function LeadSourceSelect({
  projectId,
  platform,
  onError,
  onDone,
  onSaved,
}: {
  projectId: string;
  platform: LeadSource;
  onError: OnError;
  onDone: () => void;
  /** Called after every successful save, so the page behind the dialog can show the new state at once. */
  onSaved?: () => void;
}) {
  return platform === 'meta' ? (
    <MetaSelect projectId={projectId} onError={onError} onDone={onDone} onSaved={onSaved} />
  ) : (
    <GoogleSelect projectId={projectId} onError={onError} onDone={onDone} onSaved={onSaved} />
  );
}

function MetaSelect({
  projectId,
  onError,
  onDone,
  onSaved,
}: {
  projectId: string;
  onError: OnError;
  onDone: () => void;
  onSaved: (() => void) | undefined;
}) {
  const t = useTranslations('integrations');
  const { toast } = useToast();
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [pageSaved, setPageSaved] = useState(false);
  const fail = useLatest(onError);

  const load = useCallback(async () => {
    const res = await listChoices({ projectId, platform: 'meta' });
    if (!res.ok) {
      fail.current(res.error);
      setChoices([]);
      return;
    }
    setChoices(res.data.choices);
    setPicked([]);
  }, [projectId, fail]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!choices) return <p className="text-sx-muted">{t('source.loading')}</p>;
  const forms = choices.filter((c) => c.kind === 'form');
  const pages = choices.filter((c) => c.kind === 'page');
  // Before a Page is chosen the api returns only Pages; after, the Page together with its forms.
  const single = !pageSaved && forms.length === 0;
  const list = forms.length > 0 ? forms : single ? pages : [];

  return (
    <div className="flex flex-col gap-4">
      <p className="font-label text-sx-black">{single ? t('source.pages') : t('source.forms')}</p>
      {list.length === 0 ? (
        <p className="text-sx-muted">
          {pages.length === 0 && single ? t('source.noPages') : t('source.noForms')}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {list.map((c) => (
            <li key={c.id}>
              <label className="flex items-center gap-3 text-sx-black">
                <input
                  type={single ? 'radio' : 'checkbox'}
                  name="meta-choice"
                  className="size-4 accent-sx-red"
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
                <UserText>{c.label}</UserText>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-3">
        <Button
          variant="primary"
          loading={busy}
          disabled={picked.length === 0}
          onClick={() => {
            setBusy(true);
            void saveChoices({ projectId, platform: 'meta', ids: picked }).then(async (res) => {
              setBusy(false);
              if (!res.ok) {
                onError(res.error);
                return;
              }
              toast(t('source.saved'));
              onSaved?.();
              // A saved Page reveals its forms; saved forms move on to the fields.
              if (single) {
                setPageSaved(true);
                await load();
              } else onDone();
            });
          }}
        >
          {t('source.save')}
        </Button>
        {!single ? (
          <Button variant="secondary" onClick={onDone}>
            {t('source.next')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function GoogleSelect({
  projectId,
  onError,
  onDone,
  onSaved,
}: {
  projectId: string;
  onError: OnError;
  onDone: () => void;
  onSaved: (() => void) | undefined;
}) {
  const t = useTranslations('integrations');
  const { toast } = useToast();
  const [info, setInfo] = useState<GoogleWebhookResponse | null>(null);
  const [customer, setCustomer] = useState('');
  const [busy, setBusy] = useState(false);
  const fail = useLatest(onError);

  useEffect(() => {
    void readGoogleWebhook({ projectId }).then((res) => {
      if (res.ok) setInfo(res.data);
      else fail.current(res.error);
    });
  }, [projectId, fail]);

  const copy = (value: string) => {
    void navigator.clipboard.writeText(value).then(() => toast(t('source.google.copied')));
  };

  return (
    <div className="flex flex-col gap-4">
      <Field label={t('source.google.customer')} hint={t('source.google.customerHint')}>
        <Input
          inputMode="numeric"
          dir="ltr"
          value={customer}
          onChange={(e) => setCustomer(e.target.value)}
          placeholder="123-456-7890"
        />
      </Field>
      <p className="text-sx-muted">{t('source.google.how')}</p>
      {info ? (
        <div className="flex flex-col gap-3">
          {(
            [
              ['url', info.url],
              ['key', info.key],
            ] as const
          ).map(([k, value]) => (
            <Field key={k} label={t(`source.google.${k}`)}>
              <div className="flex gap-2">
                <Input readOnly dir="ltr" value={value} />
                <Button variant="secondary" onClick={() => copy(value)}>
                  {t('source.google.copy')}
                </Button>
              </div>
            </Field>
          ))}
        </div>
      ) : (
        <p className="text-sx-muted">{t('source.loading')}</p>
      )}
      <div className="flex gap-3">
        <Button
          variant="primary"
          loading={busy}
          disabled={customer.trim() === ''}
          onClick={() => {
            setBusy(true);
            void saveChoices({ projectId, platform: 'google', ids: [customer.trim()] }).then(
              (res) => {
                setBusy(false);
                if (!res.ok) {
                  onError(res.error);
                  return;
                }
                toast(t('source.saved'));
                onSaved?.();
                onDone();
              },
            );
          }}
        >
          {t('source.save')}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          {t('source.next')}
        </Button>
      </div>
    </div>
  );
}

export function LeadSourceMapping({
  projectId,
  platform,
  onError,
  onDone,
  onSaved,
}: {
  projectId: string;
  platform: LeadSource;
  onError: OnError;
  onDone: () => void;
  onSaved?: () => void;
}) {
  const t = useTranslations('integrations');
  const { toast } = useToast();
  const [forms, setForms] = useState<LeadFormsResponse['forms'] | null>(null);
  const [values, setValues] = useState<Record<string, Record<string, MappingTarget>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<readonly string[]>([]);
  const fail = useLatest(onError);

  useEffect(() => {
    void listConnectedForms({ projectId, platform }).then((res) => {
      if (!res.ok) {
        fail.current(res.error);
        setForms([]);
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
  }, [projectId, platform, fail]);

  if (!forms) return <p className="text-sx-muted">{t('source.loading')}</p>;
  if (forms.length === 0) return <p className="text-sx-muted">{t('source.mapping.none')}</p>;

  return (
    <div className="flex flex-col gap-6">
      {forms.map((f) => (
        <div key={f.id} className="flex flex-col gap-3">
          <p className="font-label text-sx-black">
            <UserText>{f.name}</UserText>
          </p>
          <MappingStep
            questions={Object.keys(values[f.id] ?? {}).map((key) => ({ key }))}
            value={values[f.id] ?? {}}
            onChange={(next) => setValues((v) => ({ ...v, [f.id]: next }))}
            disabled={busy !== null}
          />
          <div>
            <Button
              variant="primary"
              loading={busy === f.id}
              onClick={() => {
                setBusy(f.id);
                void saveFormMapping({
                  projectId,
                  formId: f.id,
                  mapping: values[f.id] ?? {},
                }).then((res) => {
                  setBusy(null);
                  if (!res.ok) {
                    onError(res.error);
                    return;
                  }
                  toast(t('source.mapping.saved'));
                  onSaved?.();
                  // Every form saved: the dialog has nothing left to do.
                  const next = saved.includes(f.id) ? saved : [...saved, f.id];
                  setSaved(next);
                  if (forms.every((x) => next.includes(x.id))) onDone();
                });
              }}
            >
              {t('source.mapping.save')}
            </Button>
          </div>
        </div>
      ))}
      <div>
        <Button variant="secondary" onClick={onDone}>
          {t('wizard.close')}
        </Button>
      </div>
    </div>
  );
}
