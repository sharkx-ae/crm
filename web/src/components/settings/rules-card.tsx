'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import type { AutomationRule } from '../../contracts/automation.ts';
import type { LeadStatus, Source } from '../../contracts/common.ts';
import type { Stage } from '../../contracts/pipeline.ts';
import { createAutomationRule, setAutomationRuleEnabled } from '../../lib/actions/automation.ts';
import {
  FIRST_REPLY_MINUTES_MAX,
  FIRST_REPLY_MINUTES_MIN,
  LEAD_STATUSES,
  RULE_HOURS_MAX,
  RULE_HOURS_MIN,
  SOURCES,
} from '../../lib/constants.ts';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Field } from '../ui/field.tsx';
import { Icon } from '../ui/icons.tsx';
import { Input } from '../ui/input.tsx';
import { Select } from '../ui/select.tsx';
import { Switch } from '../ui/switch.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

const TRIGGERS = ['new_lead', 'no_reply', 'status_changed', 'unreviewed'] as const;
const ACTIONS = ['assign', 'notify', 'create_task', 'move_stage'] as const;

type Trigger = (typeof TRIGGERS)[number];
type ActionKind = (typeof ACTIONS)[number];
type Issue = 'sources' | 'minutes' | 'hours' | 'title' | 'stage' | null;

/** A whole number inside the range, or null when the field should be rejected. */
function whole(raw: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw);
  if (n < min || n > max) return null;
  return n;
}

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
  const [sources, setSources] = useState<Source[]>(['meta']);
  const [minutes, setMinutes] = useState('15');
  const [status, setStatus] = useState<LeadStatus>('mql');
  const [hours, setHours] = useState('24');
  const [action, setAction] = useState<ActionKind>('notify');
  const [title, setTitle] = useState('');
  const [stageId, setStageId] = useState(stages[0]?.id ?? '');
  const [enabled, setEnabled] = useState(true);
  const [issue, setIssue] = useState<Issue>(null);
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  const statusOptions = LEAD_STATUSES.map((value) => ({
    value,
    label: t(`statusName.${value}`),
  }));
  const stageOptions = stages.map((stage) => ({ value: stage.id, label: stage.name }));

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = invalid();
    if (problem) {
      setIssue(problem);
      return;
    }
    setIssue(null);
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

  const picked = SOURCES.filter((value) => sources.includes(value));

  const invalid = (): Issue => {
    if (trigger === 'new_lead' && picked.length === 0) return 'sources';
    if (
      trigger === 'no_reply' &&
      whole(minutes, FIRST_REPLY_MINUTES_MIN, FIRST_REPLY_MINUTES_MAX) === null
    ) {
      return 'minutes';
    }
    if (trigger === 'unreviewed' && whole(hours, RULE_HOURS_MIN, RULE_HOURS_MAX) === null)
      return 'hours';
    if (action === 'create_task' && title.trim().length === 0) return 'title';
    if (action === 'move_stage' && !stageId) return 'stage';
    return null;
  };

  const body = () => {
    const actions = actionOf();
    if (trigger === 'new_lead') {
      return { trigger, conditions: { sources: picked }, actions } as const;
    }
    if (trigger === 'no_reply') {
      return {
        trigger,
        conditions: {
          minutes: whole(minutes, FIRST_REPLY_MINUTES_MIN, FIRST_REPLY_MINUTES_MAX) ?? 0,
        },
        actions,
      } as const;
    }
    if (trigger === 'status_changed') {
      return { trigger, conditions: { status }, actions } as const;
    }
    return {
      trigger,
      conditions: { hours: whole(hours, RULE_HOURS_MIN, RULE_HOURS_MAX) ?? 0 },
      actions,
    } as const;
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
        <h2 id={headingId} className="font-heading text-section text-role-ink">
          {t('rulesTitle')}
        </h2>
        <form onSubmit={add} className="flex flex-col gap-4" noValidate>
          <Field label={t('when')}>
            <Select
              options={TRIGGERS.map((value) => ({ value, label: t(`trigger.${value}`) }))}
              value={trigger}
              onValueChange={(value) => {
                setTrigger(value as Trigger);
                setIssue(null);
              }}
            />
          </Field>
          {trigger === 'new_lead' ? (
            <fieldset className="flex min-w-0 flex-col gap-1.5">
              <legend className="font-label text-label">{t('source')}</legend>
              <div className="flex flex-col gap-2">
                {SOURCES.map((value) => (
                  <label
                    key={value}
                    className="flex cursor-pointer items-center gap-3 font-label text-role-ink"
                  >
                    <input
                      type="checkbox"
                      className="focus-ring size-4 accent-role-accent"
                      checked={sources.includes(value)}
                      onChange={() => {
                        setSources((current) =>
                          current.includes(value)
                            ? current.filter((item) => item !== value)
                            : [...current, value],
                        );
                        setIssue((current) => (current === 'sources' ? null : current));
                      }}
                    />
                    {t(`sourceName.${value}`)}
                  </label>
                ))}
              </div>
              {issue === 'sources' ? (
                <p
                  role="alert"
                  className="flex items-start gap-1.5 font-heading text-label text-role-ink"
                >
                  <Icon name="alert" size="sm" className="mt-0.5 flex-none text-role-danger" />
                  <span>{t('needSource')}</span>
                </p>
              ) : null}
            </fieldset>
          ) : null}
          {trigger === 'no_reply' ? (
            <Field
              label={t('waitMinutes')}
              hint={t('minutesRuleHint')}
              error={issue === 'minutes' ? t('minutesInvalid') : undefined}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={FIRST_REPLY_MINUTES_MIN}
                max={FIRST_REPLY_MINUTES_MAX}
                step={1}
                value={minutes}
                onChange={(e) => {
                  setMinutes(e.target.value);
                  setIssue((current) => (current === 'minutes' ? null : current));
                }}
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
            <Field
              label={t('hours')}
              hint={t('hoursHint')}
              error={issue === 'hours' ? t('hoursInvalid') : undefined}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={RULE_HOURS_MIN}
                max={RULE_HOURS_MAX}
                step={1}
                value={hours}
                onChange={(e) => {
                  setHours(e.target.value);
                  setIssue((current) => (current === 'hours' ? null : current));
                }}
              />
            </Field>
          ) : null}
          <Field label={t('then')}>
            <Select
              options={ACTIONS.map((value) => ({ value, label: t(`action.${value}`) }))}
              value={action}
              onValueChange={(value) => {
                setAction(value as ActionKind);
                setIssue(null);
              }}
            />
          </Field>
          {action === 'create_task' ? (
            <Field label={t('taskTitle')} error={issue === 'title' ? t('needTitle') : undefined}>
              <Input
                value={title}
                maxLength={200}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setIssue((current) => (current === 'title' ? null : current));
                }}
              />
            </Field>
          ) : null}
          {action === 'move_stage' ? (
            <Field label={t('stage')} error={issue === 'stage' ? t('needStage') : undefined}>
              <Select
                options={stageOptions}
                value={stageId}
                onValueChange={(value) => {
                  setStageId(value);
                  setIssue((current) => (current === 'stage' ? null : current));
                }}
              />
            </Field>
          ) : null}
          <div className="flex items-center gap-3">
            <Switch checked={enabled} onCheckedChange={setEnabled} label={t('enabled')} />
            <span className="text-label text-role-ink-muted">{enabled ? t('on') : t('off')}</span>
          </div>
          <div>
            <Button type="submit" icon="plus" loading={pending} disabled={busyId !== null}>
              {pending ? t('adding') : t('add')}
            </Button>
          </div>
        </form>
        {rows.length === 0 ? (
          <div className="flex flex-col gap-1">
            <p className="text-label text-role-ink">{t('empty')}</p>
            <p className="text-label text-role-ink-muted">{t('emptyBody')}</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {rows.map((rule) => (
              <li
                key={rule.id}
                className="flex flex-col gap-2 border-t border-role-line-strong pt-4"
              >
                <p className="text-label text-role-ink">{line(rule, stages, t)}</p>
                <div className="flex flex-wrap items-center gap-3">
                  <Switch
                    size="sm"
                    checked={rule.enabled}
                    disabled={pending || busyId !== null}
                    label={t('enabledFor', { name: t(`trigger.${rule.trigger}`) })}
                    onCheckedChange={(next) => toggle(rule, next)}
                  />
                  <span className="text-label text-role-ink-muted">
                    {rule.enabled ? t('on') : t('off')}
                  </span>
                  <span className="text-label text-role-ink-muted">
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
