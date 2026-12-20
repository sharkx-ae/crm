'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import type { BusinessHoursDay } from '../../contracts/projects.ts';
import { updateProjectSettings } from '../../lib/actions/projects.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Icon } from '../ui/icons.tsx';
import { Input } from '../ui/input.tsx';
import { Select } from '../ui/select.tsx';
import { Switch } from '../ui/switch.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import { SaveBar, SettingsHeader, SettingsPanel } from './settings-shell.tsx';

const FORM_ID = 'hours-form';

/** The zones the clients use (Dubai, Abu Dhabi, Morocco). */
export const ZONES = ['Asia/Dubai', 'Africa/Casablanca'] as const;

// 2024-01-01 was a Monday: ISO day n is that date plus n-1 days. Names come from Intl, so every language is right.
const dayName = (day: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, day)),
  );

/** Client settings → Business hours (F2b S4, mockup Settings → hours). */
export function HoursForm({
  projectId,
  timezone: initialZone,
  businessHours,
}: {
  projectId: string;
  timezone: string;
  businessHours: BusinessHoursDay[];
}) {
  const t = useTranslations('projects.hours');
  const locale = useLocale();
  const router = useRouter();
  const { toast } = useToast();
  const [timezone, setTimezone] = useState(initialZone);
  const [days, setDays] = useState(() => [...businessHours].sort((a, b) => a.day - b.day));
  const showError = useErrorToast();
  const [pending, start] = useTransition();

  const [saved, setSaved] = useState({ timezone: initialZone, days });
  const patch = (day: number, change: Partial<BusinessHoursDay>) =>
    setDays((ds) => ds.map((d) => (d.day === day ? { ...d, ...change } : d)));
  const bad = (d: BusinessHoursDay) => d.open && d.to <= d.from;
  const invalid = days.some(bad);
  const dirty = timezone !== saved.timezone || JSON.stringify(days) !== JSON.stringify(saved.days);
  const zones = ZONES.includes(initialZone as (typeof ZONES)[number])
    ? ZONES
    : [initialZone, ...ZONES];
  // Monday's hours go to Tuesday to Friday.
  const copyWeekdays = () => {
    const monday = days.find((d) => d.day === 1);
    if (!monday) return;
    setDays((ds) =>
      ds.map((d) =>
        d.day >= 2 && d.day <= 5
          ? { ...d, open: monday.open, from: monday.from, to: monday.to }
          : d,
      ),
    );
  };
  const discard = () => {
    setTimezone(saved.timezone);
    setDays(saved.days);
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid) {
      toast(t('invalid'), { tone: 'error' });
      return;
    }
    start(async () => {
      const res = await updateProjectSettings({ projectId, timezone, businessHours: days });
      if (!res.ok) {
        showError(res.error);
        return;
      }
      setSaved({ timezone, days });
      toast(t('saved'));
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <SettingsHeader title={t('title')} help={t('help')} />
      <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4" noValidate>
        <SettingsPanel title={t('timezone')} help={t('timezoneHint')}>
          <div className="w-full max-w-80">
            <Field label={t('timezone')}>
              <Select
                value={timezone}
                onValueChange={setTimezone}
                options={zones.map((z) => ({ value: z, label: z }))}
              />
            </Field>
          </div>
        </SettingsPanel>
        <section className="min-w-0 rounded-card border border-role-line bg-role-panel p-4 rail:p-6">
          <div className="mb-2 flex justify-end">
            <Button variant="ghost" icon="copy" onClick={copyWeekdays}>
              {t('copyWeekdays')}
            </Button>
          </div>
          <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0">
            {days.map((d) => {
              const name = dayName(d.day, locale);
              const errorId = `hours-error-${d.day}`;
              return (
                <li
                  key={d.day}
                  className="flex flex-col gap-2 rounded-field border border-role-line p-3"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="w-14 font-heading">{name}</span>
                    <Switch
                      checked={d.open}
                      onCheckedChange={(open) => patch(d.day, { open })}
                      label={t('openToggle', { day: name })}
                    />
                    <span className="w-14 text-label text-role-ink-muted">
                      {d.open ? t('open') : t('closed')}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="w-32 flex-none">
                        <Input
                          type="time"
                          size="sm"
                          value={d.from}
                          disabled={!d.open}
                          aria-label={t('opens', { day: name })}
                          aria-invalid={bad(d) || undefined}
                          aria-describedby={bad(d) ? errorId : undefined}
                          onChange={(e) => patch(d.day, { from: e.target.value })}
                        />
                      </div>
                      <span className="text-label text-role-ink-muted">{t('to')}</span>
                      <div className="w-32 flex-none">
                        <Input
                          type="time"
                          size="sm"
                          value={d.to}
                          disabled={!d.open}
                          aria-label={t('closes', { day: name })}
                          aria-invalid={bad(d) || undefined}
                          aria-describedby={bad(d) ? errorId : undefined}
                          onChange={(e) => patch(d.day, { to: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>
                  {bad(d) ? (
                    <p
                      id={errorId}
                      className="m-0 flex items-center gap-1.5 text-label text-role-ink"
                    >
                      <Icon name="alert" size="sm" className="text-role-danger" />
                      {t('timeError')}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      </form>
      <SaveBar
        dirty={dirty}
        pending={pending}
        formId={FORM_ID}
        onDiscard={discard}
        disabled={invalid}
      />
    </div>
  );
}
