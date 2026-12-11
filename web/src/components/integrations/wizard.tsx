'use client';

import { useTranslations } from 'next-intl';
import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import type { CsvImportResponse, CsvStageResponse } from '../../contracts/csv.ts';
import type { FormSnippetResponse } from '../../contracts/forms.ts';
import type { ConnectStep, HubPlatform, StartConnectResponse } from '../../contracts/hub.ts';
import type { MappingTarget } from '../../contracts/leads.ts';
import type { WaNumber } from '../../contracts/whatsapp.ts';
import type { ActionError } from '../../lib/action.ts';
import {
  readCsvImport,
  rotateFormKey,
  saveOrigins,
  startCsvImport,
} from '../../lib/actions/hub.ts';
import {
  CSV_TEMPLATE,
  CSV_TEMPLATE_FILE,
  csvTemplateText,
  matchTemplate,
} from '../../lib/csv-template.ts';
import { cx } from '../../lib/cx.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { oauthPlatform } from '../../lib/oauth-cookie.ts';
import { UserText } from '../ui/bidi.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Icon } from '../ui/icons.tsx';
import { Input, Textarea } from '../ui/input.tsx';
import { Modal } from '../ui/modal.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { Table, Td, Th } from '../ui/table.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import {
  LeadSourceMapping,
  LeadSourceOauth,
  LeadSourceSelect,
  type MetaStage,
} from './lead-source-steps.tsx';
import { WhatsAppConnect } from './whatsapp-connect.tsx';
import { WizardStages } from './wizard-stages.tsx';

/** How long the success state stays before the dialog closes by itself. */
const DONE_CLOSE_MS = 2500;

type Meta = { appId: string; configId: string; graphVersion: string };

/** The plain-words reasons a connect can be refused (api `details.reason`); anything else is the generic error toast. */
const REASONS = new Set([
  'platform_role',
  'not_configured',
  'denied',
  'code_expired',
  'page_role_missing',
  'no_pages',
  'subscribe_failed',
  'form_taken',
  'graph_unavailable',
  'signin_expired',
  'page_access_lost',
  'invalid_customer',
  'google_unavailable',
  'advertiser_missing',
  'tiktok_unavailable',
  'leads_permission_missing',
  'linkedin_account_missing',
  'linkedin_permission_missing',
  'linkedin_unavailable',
  'snapchat_org_admin_missing',
  'snapchat_unavailable',
  'snapchat_webhook_taken',
]);

export function useIntegrationError() {
  const generic = useErrorToast();
  const { toast } = useToast();
  const t = useTranslations('integrations');
  return (error: ActionError) => {
    const reason = error.details?.reason;
    if (typeof reason === 'string' && REASONS.has(reason)) {
      toast(t(`reason.${reason}`), { tone: 'error' });
      return;
    }
    generic(error);
  };
}

export function ConnectWizard({
  open,
  onOpenChange,
  projectId,
  platform,
  meta,
  nonce,
  scriptOrigin,
  numbers,
  started,
  initialSteps,
  initialIndex = 0,
  returnFocusTo,
  loading = false,
  onFinished,
  onSignInAgain,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  platform: HubPlatform;
  meta: Meta | null;
  nonce?: string;
  scriptOrigin: string;
  numbers: WaNumber[];
  started?: StartConnectResponse | null;
  /** Tests pass the six step kinds without calling the api. */
  initialSteps?: ConnectStep[];
  initialIndex?: number;
  /** The Connect button that opened the dialog: it gets the focus back on close. */
  returnFocusTo?: RefObject<HTMLElement | null>;
  /** The connect is starting (the steps are not here yet): the dialog shows a skeleton in place of the step. */
  loading?: boolean;
  /** Called once when a Meta or Google connect reaches Done. */
  onFinished?: () => void;
  /** A sign-in that lasted too long, or a resumed dialog that holds no sign-in link: starts a fresh one. */
  onSignInAgain?: () => Promise<void> | void;
}) {
  const t = useTranslations('integrations');
  const toast = useIntegrationError();
  const { toast: note } = useToast();
  const router = useRouter();
  const alive = useRef(true);
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const steps = initialSteps ?? started?.steps ?? [];
  const [index, setIndex] = useState(initialIndex);
  const [snippet, setSnippet] = useState<FormSnippetResponse | null>(
    started?.snippet ? { ...started.snippet, scriptPath: '/forms.js' } : null,
  );
  const [stage, setStage] = useState<CsvStageResponse | null>(null);
  const [mapping, setMapping] = useState<Record<string, MappingTarget>>({});
  const [summary, setSummary] = useState<CsvImportResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState(numbers);
  const [done, setDone] = useState(false);
  // The dialog opens before the connect has answered, so the snippet (website) arrives after the first render.
  useEffect(() => {
    if (started?.snippet) setSnippet({ ...started.snippet, scriptPath: '/forms.js' });
  }, [started]);
  const [metaStage, setMetaStage] = useState<MetaStage>('page');
  // Back from "Choose forms" shows the saved Page again (read-only: choosing a Page already dropped the other Pages).
  const [pageView, setPageView] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);

  const leadSource = oauthPlatform(platform);
  const step = steps[index];
  // Meta and Google change the hub card as they go (choices, fields): refresh its data after each save and when
  // the dialog closes, so the card says Connected with its account at once, without a manual reload.
  const refresh = () => router.refresh();
  const close = () => {
    if (step?.kind === 'oauth' && index !== 0) {
      setIndex(0);
      return;
    }
    onOpenChange(false);
  };
  const leave = () => {
    if (leadSource) refresh();
    onOpenChange(false);
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;

  // Meta and Google: the stages the person sees. Sign in, then the choose step (two parts for Meta), then the fields.
  const stageKeys: string[] | null =
    leadSource === 'meta'
      ? ['oauth', 'page', 'forms', 'fields']
      : leadSource === 'google'
        ? ['oauth', 'account', 'fields']
        : leadSource
          ? ['oauth', 'advertiser', 'forms', 'fields'] // TikTok, LinkedIn, Snapchat: an ad account, then its forms
          : null;
  const staged =
    stageKeys !== null && step !== undefined && ['oauth', 'select', 'mapping'].includes(step.kind);
  const current =
    !stageKeys || !step
      ? 0
      : done
        ? stageKeys.length
        : step.kind === 'oauth'
          ? 0
          : step.kind === 'select'
            ? leadSource !== 'google' && metaStage === 'forms' && !pageView
              ? 2
              : 1
            : stageKeys.length - 1;
  // The Back button steps back inside the connect flow. Esc always closes the dialog (nothing is lost: the card keeps
  // saying Setup not finished, with Continue and Disconnect).
  const canBack = staged && !done && index > 0;
  const goBack = () => {
    if (step?.kind === 'select' && leadSource === 'meta' && metaStage === 'forms' && !pageView) {
      setPageView(true);
      return;
    }
    setPageView(false);
    setIndex((i) => Math.max(0, i - 1));
  };

  // Each new step takes the focus, so a keyboard or screen-reader user starts at its top. Done has its own button.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the step or stage changes, not on every render
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (!done) region.current?.focus({ preventScroll: true });
  }, [index, metaStage, pageView, done]);

  // The success state closes the dialog by itself; the Done button does it sooner.
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => leaveRef.current(), DONE_CLOSE_MS);
    return () => clearTimeout(id);
  }, [done]);

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next && leadSource) refresh();
        onOpenChange(next);
      }}
      title={t('wizard.title', { platform: t(`platform.${platform}`) })}
      returnFocusTo={returnFocusTo}
      wide
    >
      {!step && loading ? <ConnectSkeleton label={t('source.loading')} /> : null}
      {step ? (
        <div ref={region} tabIndex={-1} className="flex flex-col gap-4 outline-none">
          {stageKeys && staged ? (
            <WizardStages
              stages={stageKeys.map((key) => t(`wizard.stage.${key}`))}
              current={current}
            />
          ) : (
            <p className="font-label text-role-ink">{t(`wizard.step.${step.kind}`)}</p>
          )}
          {done ? <DoneState platform={platform} onDone={leave} /> : null}
          {done ? null : step.kind === 'oauth' ? (
            leadSource ? (
              <LeadSourceOauth
                platform={leadSource}
                oauthUrl={started?.oauthUrl}
                onSignIn={onSignInAgain}
              />
            ) : (
              <OauthStep onClose={close} />
            )
          ) : null}
          {!done && step.kind === 'select' ? (
            leadSource ? (
              <LeadSourceSelect
                projectId={projectId}
                platform={leadSource}
                onError={toast}
                onSaved={refresh}
                onStage={setMetaStage}
                showPage={pageView}
                onContinueFromPage={() => setPageView(false)}
                onSignIn={onSignInAgain}
                onDone={() => setIndex((i) => Math.min(i + 1, steps.length - 1))}
              />
            ) : (
              <p className="text-role-ink-muted">{t('wizard.selectEmpty')}</p>
            )
          ) : null}
          {!done && step.kind === 'mapping' && leadSource ? (
            <LeadSourceMapping
              projectId={projectId}
              platform={leadSource}
              onError={toast}
              onSaved={refresh}
              onDone={() => {
                refresh();
                setDone(true);
                onFinished?.();
              }}
            />
          ) : null}
          {!done && step.kind === 'qr' ? (
            <div className="flex flex-col gap-4">
              <p className="text-start text-role-ink-muted">{t('wizard.qrHistory')}</p>
              {meta ? (
                <div className="flex flex-col gap-4">
                  <WhatsAppConnect
                    projectId={projectId}
                    appId={meta.appId}
                    configId={meta.configId}
                    graphVersion={meta.graphVersion}
                    nonce={nonce}
                    onConnected={(next) => {
                      setLinked(next);
                      router.refresh();
                    }}
                  />
                  <NumberList numbers={linked} />
                </div>
              ) : (
                <p className="text-role-ink-muted">{t('wizard.qrWaiting')}</p>
              )}
            </div>
          ) : null}
          {!done && step.kind === 'snippet' && snippet ? (
            <SnippetStep
              projectId={projectId}
              scriptOrigin={scriptOrigin}
              snippet={snippet}
              busy={busy}
              onBusy={setBusy}
              onSaved={(next) => {
                setSnippet(next);
                note(t('snippet.saved'));
                router.refresh();
                onOpenChange(false);
              }}
              onRotated={(next) => {
                setSnippet(next);
                note(t('snippet.rotated'));
              }}
            />
          ) : null}
          {!done && step.kind === 'upload' ? (
            <UploadStep
              projectId={projectId}
              busy={busy}
              onBusy={setBusy}
              onStaged={(next, matched) => {
                setStage(next);
                setMapping(matched);
                setIndex((i) => Math.min(i + 1, steps.length - 1));
              }}
            />
          ) : null}
          {!done && step.kind === 'mapping' && !leadSource && stage ? (
            <div className="flex flex-col gap-4">
              <p className="text-role-ink-muted">{t('csv.rows', { n: stage.rowCount })}</p>
              <p className="text-role-ink-muted">{t('csv.ready')}</p>
              <Button
                variant="primary"
                loading={busy}
                onClick={() => {
                  setBusy(true);
                  void startCsvImport({ projectId, uploadId: stage.uploadId, mapping }).then(
                    async (res) => {
                      setBusy(false);
                      if (!res.ok) {
                        toast(res.error);
                        return;
                      }
                      setSummary(res.data);
                      let latest = res.data;
                      let delay = 400;
                      while (
                        alive.current &&
                        openRef.current &&
                        (latest.status === 'running' || latest.status === 'staged')
                      ) {
                        await new Promise((resolve) => setTimeout(resolve, delay));
                        if (!alive.current || !openRef.current) return;
                        const again = await readCsvImport({ projectId, uploadId: stage.uploadId });
                        if (!again.ok) {
                          toast(again.error);
                          setSummary({ ...latest, status: 'failed' });
                          return;
                        }
                        latest = again.data;
                        setSummary(latest);
                        delay = Math.min(3000, Math.round(delay * 1.5));
                      }
                      router.refresh();
                      // A clean import says so in a message and closes; one with skipped rows stays open to list them.
                      if (
                        alive.current &&
                        latest.status !== 'failed' &&
                        latest.skips.length === 0
                      ) {
                        note(t('csv.summary', latest.summary));
                        onOpenChange(false);
                      }
                    },
                  );
                }}
              >
                {busy ? t('csv.starting') : t('csv.start')}
              </Button>
              {summary ? <Summary summary={summary} /> : null}
            </div>
          ) : null}
          {!done && step.kind === 'mapping' && !leadSource && !stage ? (
            <p className="text-role-ink-muted">{t('csv.help')}</p>
          ) : null}
          {canBack ? (
            <div className="flex justify-start border-role-line border-t pt-3">
              <Button variant="ghost" onClick={goBack}>
                <Icon name="arrow" size="sm" className="-scale-x-100 rtl:scale-x-100" />
                {t('wizard.back')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}

/** The dialog body while the connect starts: grey blocks where the step will be, announced once. */
function ConnectSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-4 py-2">
      <Skeleton className="h-6 w-2/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-10 w-40" />
    </div>
  );
}

/** The end of a Meta or Google connect: says it worked, closes by itself, and Done closes it sooner. */
function DoneState({ platform, onDone }: { platform: HubPlatform; onDone: () => void }) {
  const t = useTranslations('integrations');
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-6 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-role-accent-soft text-role-ink">
        <Icon name="check" size="lg" />
      </span>
      <p className="font-heading text-section text-role-ink">
        {t('wizard.done.title', { platform: t(`platform.${platform}`) })}
      </p>
      <p className="max-w-[44ch] text-role-ink-muted">{t('wizard.done.body')}</p>
      <Button variant="primary" autoFocus onClick={onDone}>
        {t('wizard.done.button')}
      </Button>
    </div>
  );
}

function OauthStep({ onClose }: { onClose: () => void }) {
  const t = useTranslations('integrations');
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-role-ink-muted">{t('wizard.oauthBody')}</p>
      <Button type="button" onClick={onClose}>
        {t('wizard.close')}
      </Button>
    </div>
  );
}

function NumberList({ numbers }: { numbers: WaNumber[] }) {
  const t = useTranslations('integrations.whatsapp.table');
  if (numbers.length === 0) return null;
  return (
    <Table aria-label={t('caption')}>
      <thead>
        <tr>
          <Th>{t('number')}</Th>
          <Th>{t('label')}</Th>
        </tr>
      </thead>
      <tbody>
        {numbers.map((n) => (
          <tr key={n.id}>
            <Td>
              <UserText>{n.phoneE164}</UserText>
            </Td>
            <Td>
              <UserText>{n.label}</UserText>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

const MAX_SITES = 20;

function SnippetStep({
  projectId,
  scriptOrigin,
  snippet,
  busy,
  onBusy,
  onSaved,
  onRotated,
}: {
  projectId: string;
  scriptOrigin: string;
  snippet: FormSnippetResponse;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onSaved: (next: FormSnippetResponse) => void;
  onRotated: (next: FormSnippetResponse) => void;
}) {
  const t = useTranslations('integrations');
  const toast = useIntegrationError();
  const { toast: note } = useToast();
  // One input per site address; there is always at least one.
  const [sites, setSites] = useState<string[]>(snippet.origins.length > 0 ? snippet.origins : ['']);
  const rows = useRef<HTMLUListElement | null>(null);
  const inputAt = (i: number) => rows.current?.querySelectorAll('input')[i];
  const [focusAt, setFocusAt] = useState<number | null>(null);
  useEffect(() => {
    if (focusAt === null) return;
    rows.current?.querySelectorAll('input')[focusAt]?.focus();
    setFocusAt(null);
  }, [focusAt]);
  const setSite = (i: number, value: string) =>
    setSites((list) => list.map((x, j) => (j === i ? value : x)));
  const addSite = () => {
    if (sites.length >= MAX_SITES) return;
    setSites((list) => [...list, '']);
    setFocusAt(sites.length);
  };
  const script = `<script src="${scriptOrigin}/forms.js" data-key="${snippet.key}" async></script>`;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-role-ink-muted">{t('snippet.help')}</p>
      <Field label={t('snippet.script')}>
        <Textarea readOnly rows={3} value={script} dir="ltr" />
      </Field>
      <Button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(script).then(() => note(t('snippet.copied')));
        }}
      >
        {t('snippet.copy')}
      </Button>
      <div className="flex flex-col gap-2">
        <p className="font-label text-label text-role-ink">{t('snippet.origins')}</p>
        <ul ref={rows} className="m-0 flex list-none flex-col gap-2 p-0">
          {sites.map((site, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity of their own; they are edited in place
            <li key={i} className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  dir="ltr"
                  inputMode="url"
                  value={site}
                  placeholder={t('snippet.placeholder')}
                  aria-label={t('snippet.site', { n: i + 1 })}
                  onChange={(e) => setSite(i, e.target.value)}
                  onKeyDown={(e) => {
                    // Enter goes to the next address (a new one after the last), never submits.
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    if (i < sites.length - 1) inputAt(i + 1)?.focus();
                    else if (site.trim()) addSite();
                  }}
                />
              </div>
              {sites.length > 1 ? (
                <IconButton
                  label={t('snippet.removeSite', { n: i + 1 })}
                  icon="x"
                  className="flex-none"
                  onClick={() => setSites((list) => list.filter((_, j) => j !== i))}
                />
              ) : null}
            </li>
          ))}
        </ul>
        <div>
          <Button
            type="button"
            icon="plus"
            disabled={sites.length >= MAX_SITES || !sites[sites.length - 1]?.trim()}
            onClick={addSite}
          >
            {t('snippet.addMore')}
          </Button>
        </div>
        <p className="text-label text-role-ink-muted">{t('snippet.originsHint')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          loading={busy}
          onClick={() => {
            const list = sites.map((line) => line.trim()).filter((line) => line.length > 0);
            if (list.length === 0) {
              note(t('snippet.needOrigin'), { tone: 'error' });
              return;
            }
            onBusy(true);
            void saveOrigins({ projectId, origins: list }).then((res) => {
              onBusy(false);
              if (!res.ok) toast(res.error);
              else onSaved(res.data);
            });
          }}
        >
          {busy ? t('snippet.saving') : t('snippet.save')}
        </Button>
        <Button
          type="button"
          loading={busy}
          onClick={() => {
            onBusy(true);
            void rotateFormKey({ projectId }).then((res) => {
              onBusy(false);
              if (!res.ok) toast(res.error);
              else onRotated(res.data);
            });
          }}
        >
          {t('snippet.rotate')}
        </Button>
      </div>
    </div>
  );
}

function UploadStep({
  projectId,
  busy,
  onBusy,
  onStaged,
}: {
  projectId: string;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onStaged: (stage: CsvStageResponse, mapping: Record<string, MappingTarget>) => void;
}) {
  const t = useTranslations('integrations');
  const toast = useErrorToast();
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const inputId = useId();
  const [mismatch, setMismatch] = useState<{
    missing: string[];
    extra: string[];
    duplicate: string[];
  } | null>(null);

  const download = () => {
    const blob = new Blob([`﻿${csvTemplateText()}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = CSV_TEMPLATE_FILE;
    link.click();
    URL.revokeObjectURL(url);
  };

  const pick = (next: File | null) => {
    setFile(next);
    setMismatch(null);
  };

  return (
    <div className="flex w-full flex-col gap-5">
      <p className="text-role-ink-muted">{t('csv.help')}</p>
      <section className="flex flex-col gap-2">
        <h3 className="flex items-center gap-2 font-label text-role-ink">
          <StepNumber n={1} />
          {t('csv.step1')}
        </h3>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-role-line bg-role-hover px-4 py-3">
          <p className="min-w-0 flex-1 text-label text-role-ink-muted">
            {t('csv.columns', { columns: CSV_TEMPLATE.map((c) => c.header).join(', ') })}
          </p>
          <Button icon="download" onClick={download}>
            {t('csv.template')}
          </Button>
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="flex items-center gap-2 font-label text-role-ink">
          <StepNumber n={2} />
          {t('csv.step2')}
        </h3>
        <input
          id={inputId}
          type="file"
          accept=".csv,text/csv,text/plain"
          aria-label={t('csv.file')}
          className="peer sr-only"
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />
        {file ? (
          <div className="flex items-center gap-3 rounded-card border border-role-line bg-role-panel px-4 py-3">
            <span className="grid size-10 flex-none place-items-center rounded-field bg-role-accent-soft text-role-accent">
              <Icon name="note" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-label text-role-ink">{file.name}</p>
              <p className="text-label text-role-ink-muted">{fileSize(file.size)}</p>
            </div>
            <IconButton
              label={t('csv.remove')}
              icon="x"
              disabled={busy}
              onClick={() => pick(null)}
            />
          </div>
        ) : (
          <label
            htmlFor={inputId}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) pick(dropped);
            }}
            className={cx(
              'flex cursor-pointer flex-col items-center gap-1.5 rounded-card border-2 border-dashed px-6 py-8 text-center transition-colors duration-150 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-role-accent',
              over
                ? 'border-role-accent bg-role-accent-soft'
                : 'border-role-line-strong bg-role-panel hover:bg-role-page',
            )}
          >
            <span className="mb-1 grid size-12 place-items-center rounded-full bg-role-accent-soft text-role-accent">
              <Icon name="upload" size="lg" />
            </span>
            <span className="font-heading text-role-ink">{t('csv.drop')}</span>
            <span className="text-label text-role-ink-muted">{t('csv.browse')}</span>
          </label>
        )}
      </section>
      {mismatch ? (
        <div
          role="alert"
          className="flex w-full flex-col gap-1 rounded-btn border border-role-danger/30 bg-role-accent-soft px-4 py-3 text-role-ink"
        >
          <p className="font-label">{t('csv.mismatch')}</p>
          {mismatch.missing.length > 0 ? (
            <p className="text-label">
              {t('csv.missing', { columns: mismatch.missing.join(', ') })}
            </p>
          ) : null}
          {mismatch.extra.length > 0 ? (
            <p className="text-label">{t('csv.extra', { columns: mismatch.extra.join(', ') })}</p>
          ) : null}
          {mismatch.duplicate.length > 0 ? (
            <p className="text-label">
              {t('csv.twice', { columns: mismatch.duplicate.join(', ') })}
            </p>
          ) : null}
          <p className="text-label text-role-ink-muted">{t('csv.useTemplate')}</p>
        </div>
      ) : null}
      <div className="flex justify-end">
        <Button
          variant="primary"
          loading={busy}
          disabled={!file}
          onClick={() => {
            if (!file) return;
            onBusy(true);
            void file.text().then(async (text) => {
              const res = await fetch(`/api/projects/${projectId}/csv-imports`, {
                method: 'POST',
                headers: { 'content-type': 'text/plain' },
                body: text,
              });
              onBusy(false);
              if (!res.ok) {
                toast({ code: 'VALIDATION' });
                return;
              }
              const json: unknown = await res.json();
              const parsed = csvSafe(json);
              if (!parsed) {
                toast({ code: 'INTERNAL' });
                return;
              }
              // The file must be the template: the same columns, so nothing is guessed. A different one is told what to fix.
              const check = matchTemplate(parsed.headers);
              if (!check.ok) {
                setMismatch(check);
                return;
              }
              setMismatch(null);
              onStaged(parsed, check.mapping);
            });
          }}
        >
          {busy ? t('csv.uploading') : t('csv.upload')}
        </Button>
      </div>
    </div>
  );
}

function StepNumber({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-6 flex-none place-items-center rounded-full bg-yan-indigo font-label text-label text-white tabular-nums"
    >
      {n}
    </span>
  );
}

function fileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function csvSafe(json: unknown): CsvStageResponse | null {
  if (!json || typeof json !== 'object') return null;
  const row = json as CsvStageResponse;
  if (typeof row.uploadId !== 'string' || !Array.isArray(row.headers)) return null;
  return row;
}

function Summary({ summary }: { summary: CsvImportResponse }) {
  const t = useTranslations('integrations');
  return (
    <div className="flex flex-col gap-2">
      <p>
        {summary.status === 'failed'
          ? t('csv.failed')
          : summary.status === 'running'
            ? t('csv.running')
            : t('csv.summary', summary.summary)}
      </p>
      {summary.skips.length > 0 ? (
        <ul className="m-0 list-none p-0 text-role-ink-muted">
          {summary.skips.map((skip) => (
            <li key={skip.row}>{t('csv.skipLine', { row: skip.row })}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
