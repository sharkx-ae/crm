'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import type { AutomationSettings } from '../../contracts/automation.ts';
import { saveAutomation } from '../../lib/actions/automation.ts';
import { FIRST_REPLY_MINUTES_MAX, FIRST_REPLY_MINUTES_MIN } from '../../lib/constants.ts';
import { Link, useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { Switch } from '../ui/switch.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/** Settings → Automation (F12). One Save sends the round-robin switch and the reply window. */
export function AutomationForm({
  projectId,
  initial,
}: {
  projectId: string;
  initial: AutomationSettings;
}) {
  const t = useTranslations('automation');
  const router = useRouter();
  const { toast } = useToast();
  const showError = useErrorToast();
  const [roundRobin, setRoundRobin] = useState(initial.roundRobin);
  const [minutes, setMinutes] = useState(String(initial.firstReplyMinutes));
  const [pending, start] = useTransition();

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await saveAutomation({
        projectId,
        roundRobin,
        firstReplyMinutes: Number(minutes),
      });
      if (!res.ok) {
        showError(res.error);
        return;
      }
      setRoundRobin(res.data.roundRobin);
      setMinutes(String(res.data.firstReplyMinutes));
      toast(t('saved'));
      router.refresh();
    });
  };

  return (
    <Card>
      <form onSubmit={save} className="flex max-w-md flex-col gap-5" noValidate>
        <div>
          <h2 className="font-heading text-section text-role-ink">{t('title')}</h2>
          <p className="text-label text-role-ink-muted">
            {t.rich('help', {
              hours: (chunks) => (
                <Link
                  href={`/p/${projectId}/settings/hours`}
                  className="focus-ring text-role-ink underline"
                >
                  {chunks}
                </Link>
              ),
            })}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Switch checked={roundRobin} onCheckedChange={setRoundRobin} label={t('roundRobin')} />
          <span className="text-label text-role-ink-muted">{roundRobin ? t('on') : t('off')}</span>
        </div>
        <Field label={t('minutes')} hint={t('minutesHint')}>
          <Input
            type="number"
            inputMode="numeric"
            min={FIRST_REPLY_MINUTES_MIN}
            max={FIRST_REPLY_MINUTES_MAX}
            step={1}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </Field>
        <div>
          <Button variant="primary" type="submit" loading={pending}>
            {pending ? t('saving') : t('save')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
