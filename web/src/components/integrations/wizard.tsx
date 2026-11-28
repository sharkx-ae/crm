'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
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
import { useRouter } from '../../lib/i18n/navigation.ts';
import { MappingStep } from '../mapping/mapping-step.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Textarea } from '../ui/input.tsx';
import { Modal } from '../ui/modal.tsx';
import { Table, Td, Th } from '../ui/table.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import { LeadSourceMapping, LeadSourceOauth, LeadSourceSelect } from './lead-source-steps.tsx';
import { WhatsAppConnect } from './whatsapp-connect.tsx';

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
  'invalid_customer',
  'google_unavailable',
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

  const leadSource = platform === 'meta' || platform === 'google' ? platform : null;
  const step = steps[index];
  const close = () => {
    if (step?.kind === 'oauth' && index !== 0) {
      setIndex(0);
      return;
    }
    onOpenChange(false);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('wizard.title', { platform: t(`platform.${platform}`) })}
      wide
    >
      {step ? (
        <div className="flex flex-col gap-4">
          <p className="font-label text-sx-black">{t(`wizard.step.${step.kind}`)}</p>
          {step.kind === 'oauth' ? (
            leadSource ? (
              <LeadSourceOauth platform={leadSource} oauthUrl={started?.oauthUrl} />
            ) : (
              <OauthStep onClose={close} />
            )
          ) : null}
          {step.kind === 'select' ? (
            leadSource ? (
              <LeadSourceSelect
                projectId={projectId}
                platform={leadSource}
                onError={toast}
                onDone={() => setIndex((i) => Math.min(i + 1, steps.length - 1))}
              />
            ) : (
              <p className="text-sx-muted">{t('wizard.selectEmpty')}</p>
            )
          ) : null}
          {step.kind === 'mapping' && leadSource ? (
            <LeadSourceMapping
              projectId={projectId}
              platform={leadSource}
              onError={toast}
              onDone={() => onOpenChange(false)}
            />
          ) : null}
          {step.kind === 'qr' ? (
            <div className="flex flex-col gap-4">
              <p className="text-start text-sx-muted">{t('wizard.qrHistory')}</p>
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
                <p className="text-sx-muted">{t('wizard.qrWaiting')}</p>
              )}
            </div>
          ) : null}
          {step.kind === 'snippet' && snippet ? (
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
              }}
              onRotated={(next) => {
                setSnippet(next);
                note(t('snippet.rotated'));
              }}
            />
          ) : null}
          {step.kind === 'upload' ? (
            <UploadStep
              projectId={projectId}
              busy={busy}
              onBusy={setBusy}
              onStaged={(next) => {
                setStage(next);
                setMapping(next.suggested);
                setIndex((i) => Math.min(i + 1, steps.length - 1));
              }}
            />
          ) : null}
          {step.kind === 'mapping' && !leadSource && stage ? (
            <div className="flex flex-col gap-4">
              <p className="text-sx-muted">{t('csv.rows', { n: stage.rowCount })}</p>
              <MappingStep
                questions={stage.headers.map((key, i) => ({ key, sample: stage.sample[i] }))}
                value={mapping}
                onChange={setMapping}
                disabled={busy}
              />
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
                    },
                  );
                }}
              >
                {busy ? t('csv.starting') : t('csv.start')}
              </Button>
              {summary ? <Summary summary={summary} /> : null}
            </div>
          ) : null}
          {step.kind === 'mapping' && !stage ? (
            <p className="text-sx-muted">{t('csv.help')}</p>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}

function OauthStep({ onClose }: { onClose: () => void }) {
  const t = useTranslations('integrations');
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sx-muted">{t('wizard.oauthBody')}</p>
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
  const [origins, setOrigins] = useState(snippet.origins.join('\n'));
  const script = `<script src="${scriptOrigin}/forms.js" data-key="${snippet.key}" async></script>`;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sx-muted">{t('snippet.help')}</p>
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
      <Field label={t('snippet.origins')} hint={t('snippet.originsHint')}>
        <Textarea rows={4} value={origins} onChange={(e) => setOrigins(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          loading={busy}
          onClick={() => {
            const list = origins
              .split('\n')
              .map((line) => line.trim())
              .filter((line) => line.length > 0);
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
  onStaged: (stage: CsvStageResponse) => void;
}) {
  const t = useTranslations('integrations');
  const toast = useErrorToast();
  const [file, setFile] = useState<File | null>(null);

  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sx-muted">{t('csv.help')}</p>
      <label className="flex w-full flex-col gap-1.5 font-label text-label">
        {t('csv.file')}
        <input
          type="file"
          accept=".csv,text/csv,text/plain"
          className="focus-ring block w-full text-body"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </label>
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
            onStaged(parsed);
          });
        }}
      >
        {busy ? t('csv.uploading') : t('csv.upload')}
      </Button>
    </div>
  );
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
        <ul className="m-0 list-none p-0 text-sx-muted">
          {summary.skips.map((skip) => (
            <li key={skip.row}>{t('csv.skipLine', { row: skip.row })}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
