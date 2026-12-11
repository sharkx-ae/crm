'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import {
  type ConversionMappingRow,
  googleConversionActionId,
  metaEventName,
} from '../../contracts/conversion.ts';
import { saveConversionMapping } from '../../lib/actions/conversion.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Input } from '../ui/input.tsx';
import { Switch } from '../ui/switch.tsx';
import { Table, Td, Th } from '../ui/table.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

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
      ...(r.metaEvent.trim() && !metaEventName.safeParse(r.metaEvent).success
        ? { meta: true as const }
        : {}),
      ...(r.googleEvent.trim() && !googleConversionActionId.safeParse(r.googleEvent.trim()).success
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

  return (
    <Card flush>
      <form onSubmit={save} noValidate>
        <div className="px-4 pt-4 pb-3 rail:px-6 rail:pt-6">
          <h2 className="font-heading text-section text-role-ink">{t('title')}</h2>
          <p className="mt-1 text-role-ink-muted">{t('help')}</p>
        </div>
        <Table aria-label={t('tableLabel')}>
          <thead>
            <tr>
              <Th>{t('col.status')}</Th>
              <Th>{t('col.meta')}</Th>
              <Th>{t('col.google')}</Th>
              <Th>{t('col.send')}</Th>
            </tr>
          </thead>
          <tbody>
            {initial.map((m, i) => {
              const r = rows[i] as Draft;
              const status = ts(m.status);
              return (
                <tr key={m.status}>
                  <Td strong>{status}</Td>
                  <Td>
                    <Input
                      size="sm"
                      value={r.metaEvent}
                      maxLength={50}
                      placeholder={t('metaOff')}
                      aria-label={t('metaLabel', { status })}
                      aria-invalid={errors[i]?.meta ? true : undefined}
                      onChange={(e) => edit(i, { metaEvent: e.target.value })}
                    />
                  </Td>
                  <Td>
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
                  </Td>
                  <Td>
                    <Switch
                      checked={r.enabled}
                      label={t('sendLabel', { status })}
                      onCheckedChange={(enabled) => edit(i, { enabled })}
                    />
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        <p className="px-4 pt-3 text-label text-role-ink-muted rail:px-6">{t('hint')}</p>
        <div className="px-4 py-4 rail:px-6">
          <Button variant="primary" type="submit" loading={pending} disabled={!dirty}>
            {pending ? t('saving') : t('save')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
