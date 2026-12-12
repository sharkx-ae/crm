'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useTransition } from 'react';
import {
  type ActionCatalog,
  type ActorTranslator,
  type AuditTable,
  actionLabel,
  actorLine,
} from '../../lib/audit-present.ts';
import {
  type AuditFilters,
  auditSearch,
  auditZone,
  auditZoneInstant,
} from '../../lib/audit-url.ts';
import { KNOWN_AUDIT_ACTIONS as knownAuditActions } from '../../lib/constants.ts';
import { createFormat, EMPTY, zoneLabel } from '../../lib/i18n/format.ts';
import { Link, usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import type { Locale } from '../../lib/i18n/routing.ts';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Card, CardToolbar } from '../ui/card.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { Select } from '../ui/select.tsx';
import { Table, Td, Th } from '../ui/table.tsx';

// The audit log (F1e). Filters live in the address. The table shows when, who, the action and the client.
// `getAudit` has already dropped `meta`: a reason, a dataset id or an email is not in these props.

const LABELED = new Set<string>([...knownAuditActions, 'user.locale_changed']);

type Person = { id: string; name: string };
type ClientOption = { id: string; name: string; timezone: string };

export function AuditScreen({
  data,
  filters,
  timeZone,
  people,
  clients,
}: {
  data: AuditTable;
  filters: AuditFilters;
  /** Zone of the date inputs: the selected client, or Asia/Dubai. */
  timeZone: string;
  people: Person[];
  clients: ClientOption[];
}) {
  const t = useTranslations('audit');
  const tActor = useTranslations('audit.actor');
  const tActions = useTranslations('audit.actions');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();

  const go = (change: Partial<AuditFilters>) =>
    start(() => router.replace(`${pathname}${auditSearch(filters, change)}`, { scroll: false }));

  const actorT: ActorTranslator = (key, values) => {
    if (key === 'clientUser' && values) return tActor('clientUser', values);
    if (key === 'system') return tActor('system');
    return tActor('unknown');
  };

  const rawCatalog: ActionCatalog = Object.assign((_key: never) => '', {
    has: (_key: never) => false,
  });
  const labelFor = (action: string) =>
    LABELED.has(action) ? tActions(action as 'auth.login') : actionLabel(action, rawCatalog);

  const userOptions = withCurrent(
    [{ value: '', label: t('allUsers') }, ...people.map((p) => ({ value: p.id, label: p.name }))],
    filters.userId,
    data.entries.find((entry) => entry.actorId === filters.userId)?.actorName?.trim() ||
      t('selectedUser'),
  );
  const actionOptions = withCurrent(
    [
      { value: '', label: t('allActions') },
      ...knownAuditActions.map((action) => ({ value: action, label: labelFor(action) })),
    ],
    filters.action,
    labelFor(filters.action),
  );
  const clientOptions = withCurrent(
    [
      { value: '', label: t('allClients') },
      ...clients.map((client) => ({ value: client.id, label: client.name })),
    ],
    filters.projectId,
    t('selectedClient'),
  );

  const filtered = Boolean(
    filters.userId || filters.action || filters.projectId || filters.from || filters.to,
  );
  const zoneName = zoneLabel(timeZone, locale, auditZoneInstant(filters, timeZone));

  return (
    <Card flush fill aria-busy={pending || undefined}>
      <CardToolbar>
        <Select
          size="sm"
          fit
          aria-label={t('user')}
          value={filters.userId}
          onValueChange={(userId) => go({ userId })}
          options={userOptions}
        />
        <Select
          size="sm"
          fit
          aria-label={t('action')}
          value={filters.action}
          onValueChange={(action) => go({ action })}
          options={actionOptions}
        />
        <Select
          size="sm"
          fit
          aria-label={t('client')}
          value={filters.projectId}
          onValueChange={(projectId) => go({ projectId })}
          options={clientOptions}
        />
        <div className="w-[9.5rem]">
          <Field label={t('from')}>
            <Input
              size="sm"
              type="date"
              value={filters.from}
              onChange={(e) => go({ from: e.target.value })}
            />
          </Field>
        </div>
        <div className="w-[9.5rem]">
          <Field label={t('to')}>
            <Input
              size="sm"
              type="date"
              value={filters.to}
              onChange={(e) => go({ to: e.target.value })}
            />
          </Field>
        </div>
        <p className="basis-full text-label text-role-ink-muted">
          {t.rich('dateZone', {
            zone: zoneName,
            z: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
          })}
        </p>
      </CardToolbar>
      {data.entries.length === 0 ? (
        <EmptyState
          title={filtered ? t('empty.matchTitle') : t('empty.noneTitle')}
          action={
            filtered ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  go({ userId: '', action: '', projectId: '', from: '', to: '', cursor: '' })
                }
              >
                {t('clear')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table aria-label={t('table')}>
          <thead>
            <tr>
              <Th>{t('columns.when')}</Th>
              <Th>{t('columns.who')}</Th>
              <Th>{t('columns.action')}</Th>
              <Th>{t('columns.client')}</Th>
            </tr>
          </thead>
          <tbody>
            {data.entries.map((entry) => (
              <tr key={entry.id}>
                <Td>
                  <WhenCell at={entry.at} timeZone={auditZone(entry.projectId ?? '', clients)} />
                </Td>
                <Td>
                  <UserText>{actorLine(entry, actorT)}</UserText>
                </Td>
                <Td>{labelFor(entry.action)}</Td>
                <Td>{entry.projectName ? <UserText>{entry.projectName}</UserText> : EMPTY}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {data.entries.length > 0 && data.nextCursor ? (
        <div className="flex flex-none justify-end border-t border-role-line px-4 py-3 rail:px-6">
          <Button variant="secondary" size="sm" asChild>
            <Link href={`${pathname}${auditSearch(filters, { cursor: data.nextCursor })}`}>
              {t('older')}
            </Link>
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

function withCurrent(
  options: { value: string; label: string }[],
  value: string,
  label: string,
): { value: string; label: string }[] {
  if (!value || options.some((option) => option.value === value)) return options;
  return [...options, { value, label }];
}

function WhenCell({ at, timeZone }: { at: string; timeZone: string }) {
  const locale = useLocale() as Locale;
  const text = createFormat({ locale, timeZone }).dateTime(at);
  const zone = zoneLabel(timeZone, locale, new Date(at));
  return (
    <bdi dir="ltr" className="whitespace-nowrap tabular-nums">
      {text} {zone}
    </bdi>
  );
}
