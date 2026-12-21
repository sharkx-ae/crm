'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import type { ConversionMappingRow } from '../../contracts/conversion.ts';
import { saveConversionMapping } from '../../lib/actions/conversion.ts';
import { isGoogleConversionActionId, isMetaEventName } from '../../lib/constants.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Input } from '../ui/input.tsx';
import { Switch } from '../ui/switch.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import { SaveBar, SettingsHeader } from './settings-shell.tsx';

const FORM_ID = 'conversion-mapping-form';

type Draft = { metaEvent: string; googleEvent: string; enabled: boolean };
type Errors = { meta?: true; google?: true };

const draftOf = (r: ConversionMappingRow): Draft => ({
  metaEvent: r.metaEvent ?? '',
  googleEvent: r.googleEvent ?? '',
  enabled: r.enabled,
});
const same = (a: Draft, b: Draft) =>
  a.metaEvent === b.metaEvent && a.googleEvent === b.googleEvent && a.enabled === b.enabled;

/**
 * Settings → Conversion feedback, mapping table (F11b, mockup). One switch per lead status covers both platforms;
 * an empty field turns that platform off for the status. Save sends only the rows that changed, one request each.
 */
export function ConversionMappings({
  projectId,
  initial,
}: {
  projectId: string;
  initial: ConversionMappingRow[];
}) {
  const t = useTranslations('conversion.mapping');
  const ts = useTranslations('conversion.status');
  const router = useRouter();
  const { toast } = useToast();
  const showError = useErrorToast();
  const [saved, setSaved] = useState(() => initial.map(draftOf));
  const [rows, setRows] = useState(() => initial.map(draftOf));
  const [errors, setErrors] = useState<Errors[]>(() => initial.map(() => ({})));
  const [pending, start] = useTransition();

  const edit = (i: number, patch: Partial<Draft>) => {
    setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
    setErrors((es) => es.map((e, k) => (k === i ? {} : e)));
  };
  const dirty = rows.some((r, i) => !same(r, saved[i] as Draft));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const found = rows.map<Errors>((r) => ({
      ...(r.metaEvent.trim() && !isMetaEventName(r.metaEvent) ? { meta: true as const } : {}),
      ...(r.googleEvent.trim() && !isGoogleConversionActionId(r.googleEvent.trim())
        ? { google: true as const }
        : {}),
    }));
    setErrors(found);
    if (found.some((x) => x.meta || x.google)) {
      toast(t('invalid'), { tone: 'error' });
      return;
    }
    start(async () => {
      const next = [...saved];
      for (const [i, r] of rows.entries()) {
        if (same(r, saved[i] as Draft)) continue;
        const res = await saveConversionMapping({
          projectId,
          status: (initial[i] as ConversionMappingRow).status,
          metaEvent: r.metaEvent.trim() || null,
          googleEvent: r.googleEvent.trim() || null,
          enabled: r.enabled,
        });
        if (!res.ok) {
          setSaved(next); // what did save stays saved
          showError(res.error);
          return;
        }
        next[i] = draftOf(res.data);
      }
      setSaved(next);
      setRows(next);
      toast(t('saved'));
      router.refresh();
    });
  };

  const discard = () => {
    setRows(saved);
    setErrors(initial.map(() => ({})));
  };
  const ROW = 'md:grid md:grid-cols-[1fr_1.5fr_1.5fr_auto] md:items-center md:gap-4';

  return (
    <div className="flex flex-col gap-4">
      <SettingsHeader title={t('title')} help={t('help')} />
      <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
        <section
          aria-label={t('tableLabel')}
          className="min-w-0 rounded-card border border-role-line bg-role-panel p-4 rail:p-6"
        >
          <div
            aria-hidden="true"
            className={`${ROW} yan-label hidden rounded-field bg-role-raised px-3 py-2 text-role-ink`}
          >
            <span>{t('whenMarked')}</span>
            <span>{t('sendToMeta')}</span>
            <span>{t('sendToGoogle')}</span>
            <span>{t('col.send')}</span>
          </div>
          <ul className="m-0 flex list-none flex-col p-0">
            {initial.map((m, i) => {
              const r = rows[i] as Draft;
              const status = ts(m.status);
              return (
                <li
                  key={m.status}
                  className={`${ROW} relative flex flex-col gap-3 border-b border-role-line py-4 last:border-b-0 md:px-3`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-heading">{status}</span>
                  </div>
                  <div>
                    <span className="mb-1 block text-label text-role-ink-muted md:hidden">
                      {t('sendToMeta')}
                    </span>
                    <Input
                      size="sm"
                      value={r.metaEvent}
                      maxLength={50}
                      placeholder={t('metaOff')}
                      aria-label={t('metaLabel', { status })}
                      aria-invalid={errors[i]?.meta ? true : undefined}
                      onChange={(e) => edit(i, { metaEvent: e.target.value })}
                    />
                  </div>
                  <div>
                    <span className="mb-1 block text-label text-role-ink-muted md:hidden">
                      {t('sendToGoogle')}
                    </span>
                    <Input
                      size="sm"
                      dir="ltr"
                      inputMode="numeric"
                      value={r.googleEvent}
                      maxLength={20}
                      placeholder={t('googleOff')}
                      aria-label={t('googleLabel', { status })}
                      aria-invalid={errors[i]?.google ? true : undefined}
                      onChange={(e) => edit(i, { googleEvent: e.target.value })}
                    />
                  </div>
                  <span className="absolute end-0 top-4 md:static">
                    <Switch
                      checked={r.enabled}
                      label={t('sendLabel', { status })}
                      onCheckedChange={(enabled) => edit(i, { enabled })}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-label text-role-ink-muted">{t('hint')}</p>
        </section>
      </form>
      <SaveBar dirty={dirty} pending={pending} formId={FORM_ID} onDiscard={discard} />
    </div>
  );
}
