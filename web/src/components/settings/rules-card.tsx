'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import {
  type AutomationRule,
  FIRST_REPLY_MINUTES_MAX,
  FIRST_REPLY_MINUTES_MIN,
  RULE_HOURS_MAX,
  RULE_HOURS_MIN,
} from '../../contracts/automation.ts';
import { type LeadStatus, leadStatus, type Source, source } from '../../contracts/common.ts';
import type { Stage } from '../../contracts/pipeline.ts';
import { createAutomationRule, setAutomationRuleEnabled } from '../../lib/actions/automation.ts';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { Select } from '../ui/select.tsx';
import { Switch } from '../ui/switch.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

const TRIGGERS = ['new_lead', 'no_reply', 'status_changed', 'unreviewed'] as const;
const ACTIONS = ['assign', 'notify', 'create_task', 'move_stage'] as const;

type Trigger = (typeof TRIGGERS)[number];
type ActionKind = (typeof ACTIONS)[number];

/** The rules list and the add form. Save on the settings card stays the only red button. */
export function RulesCard({
  projectId,
  rules,
  stages,
}: {
  projectId: string;
  rules: AutomationRule[];
  stages: Stage[];
}) {
  const t = useTranslations('automation');
  const headingId = useId();
  const { toast } = useToast();
  const showError = useErrorToast();
  const [rows, setRows] = useState(rules);
  const [trigger, setTrigger] = useState<Trigger>('new_lead');
  const [leadSource, setLeadSource] = useState<Source>('meta');
  const [minutes, setMinutes] = useState('15');
  const [status, setStatus] = useState<LeadStatus>('mql');
  const [hours, setHours] = useState('24');
  const [action, setAction] = useState<ActionKind>('notify');
  const [title, setTitle] = useState('');
  const [stageId, setStageId] = useState(stages[0]?.id ?? '');
  const [enabled, setEnabled] = useState(true);
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  const sourceOptions = source.options.map((value) => ({
    value,
    label: t(`sourceName.${value}`),
  }));
  const statusOptions = leadStatus.options.map((value) => ({
    value,
    label: t(`statusName.${value}`),
  }));
  const stageOptions = stages.map((stage) => ({ value: stage.id, label: stage.name }));

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (action === 'move_stage' && !stageId) {
      toast(t('needStage'));
      return;
    }
    start(async () => {
      const res = await createAutomationRule({ projectId, enabled, ...body() });
      if (!res.ok) {
        showError(res.error);
        return;
      }
      setRows((current) => [...current, res.data]);
      toast(t('added'));
    });
  };

  const body = () => {
    const actions = actionOf();
    if (trigger === 'new_lead') {
      return { trigger, conditions: { sources: [leadSource] }, actions } as const;
    }
    if (trigger === 'no_reply') {
      return { trigger, conditions: { minutes: Number(minutes) }, actions } as const;
    }
    if (trigger === 'status_changed') {
      return { trigger, conditions: { status }, actions } as const;
    }
    return { trigger, conditions: { hours: Number(hours) }, actions } as const;
  };

  const actionOf = () => {
    if (action === 'create_task') return [{ kind: 'create_task' as const, title: title.trim() }];
    if (action === 'move_stage') return [{ kind: 'move_stage' as const, stageId }];
    if (action === 'assign') return [{ kind: 'assign' as const }];
    return [{ kind: 'notify' as const }];
  };

  const toggle = (rule: AutomationRule, next: boolean) => {
    setBusyId(rule.id);
    void setAutomationRuleEnabled({ projectId, ruleId: rule.id, enabled: next }).then((res) => {
      setBusyId(null);
      if (!res.ok) {
        showError(res.error);
        return;
      }
      setRows((current) => current.map((row) => (row.id === res.data.id ? res.data : row)));
    });
  };

  return (
    <Card>
      <section aria-labelledby={headingId} className="flex max-w-md flex-col gap-5">
        <h2 id={headingId} className="font-heading text-section text-sx-black">
          {t('rulesTitle')}
        </h2>
        <form onSubmit={add} className="flex flex-col gap-4" noValidate>
          <Field label={t('when')}>
            <Select
              options={TRIGGERS.map((value) => ({ value, label: t(`trigger.${value}`) }))}
              value={trigger}
              onValueChange={(value) => setTrigger(value as Trigger)}
            />
          </Field>
          {trigger === 'new_lead' ? (
            <Field label={t('source')}>
              <Select
                options={sourceOptions}
                value={leadSource}
                onValueChange={(value) => setLeadSource(value as Source)}
              />
            </Field>
          ) : null}
          {trigger === 'no_reply' ? (
            <Field label={t('waitMinutes')} hint={t('minutesRuleHint')}>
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
          ) : null}
          {trigger === 'status_changed' ? (
            <Field label={t('status')}>
              <Select
                options={statusOptions}
                value={status}
                onValueChange={(value) => setStatus(value as LeadStatus)}
              />
            </Field>
          ) : null}
          {trigger === 'unreviewed' ? (
            <Field label={t('hours')} hint={t('hoursHint')}>
              <Input
                type="number"
                inputMode="numeric"
                min={RULE_HOURS_MIN}
                max={RULE_HOURS_MAX}
                step={1}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            </Field>
          ) : null}
          <Field label={t('then')}>
            <Select
              options={ACTIONS.map((value) => ({ value, label: t(`action.${value}`) }))}
              value={action}
              onValueChange={(value) => setAction(value as ActionKind)}
            />
          </Field>
          {action === 'create_task' ? (
            <Field label={t('taskTitle')}>
              <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </Field>
          ) : null}
          {action === 'move_stage' ? (
            <Field label={t('stage')}>
              <Select options={stageOptions} value={stageId} onValueChange={setStageId} />
            </Field>
          ) : null}
          <div className="flex items-center gap-3">
            <Switch checked={enabled} onCheckedChange={setEnabled} label={t('enabled')} />
            <span className="text-label text-sx-muted">{enabled ? t('on') : t('off')}</span>
          </div>
          <div>
            <Button type="submit" icon="plus" loading={pending} disabled={busyId !== null}>
              {pending ? t('adding') : t('add')}
            </Button>
          </div>
        </form>
        {rows.length === 0 ? (
          <p className="text-label text-sx-muted">{t('empty')}</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {rows.map((rule) => (
              <li key={rule.id} className="flex flex-col gap-2 border-t border-sx-line pt-4">
                <p className="text-label text-sx-black">{line(rule, stages, t)}</p>
                <div className="flex flex-wrap items-center gap-3">
                  <Switch
                    size="sm"
                    checked={rule.enabled}
                    disabled={pending || busyId !== null}
                    label={t('enabledFor', { name: t(`trigger.${rule.trigger}`) })}
                    onCheckedChange={(next) => toggle(rule, next)}
                  />
                  <span className="text-label text-sx-muted">
                    {rule.enabled ? t('on') : t('off')}
                  </span>
                  <span className="text-label text-sx-muted">
                    {t('runCount', { count: rule.runCount })}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Card>
  );
}

function line(
  rule: AutomationRule,
  stages: Stage[],
  t: ReturnType<typeof useTranslations<'automation'>>,
): string {
  const action = rule.actions[0];
  const then =
    action.kind === 'assign'
      ? t('thenText.assign')
      : action.kind === 'notify'
        ? t('thenText.notify')
        : action.kind === 'create_task'
          ? t('thenText.create_task', { title: action.title })
          : t('thenText.move_stage', {
              stage: stages.find((stage) => stage.id === action.stageId)?.name ?? t('stage'),
            });
  const when =
    rule.trigger === 'new_lead'
      ? t('whenText.new_lead', {
          source: rule.conditions.sources.map((value) => t(`sourceName.${value}`)).join(', '),
        })
      : rule.trigger === 'no_reply'
        ? t('whenText.no_reply', { minutes: rule.conditions.minutes })
        : rule.trigger === 'status_changed'
          ? t('whenText.status_changed', { status: t(`statusName.${rule.conditions.status}`) })
          : t('whenText.unreviewed', { hours: rule.conditions.hours });
  return t('summary', { when, then });
}
