'use client';

import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition } from 'react';
import type { ContactProfile, ContactsPage } from '../../contracts/contacts.ts';
import { type ContactFilters, contactsSearch } from '../../lib/contacts-url.ts';
import { usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { SLOW_POLL_MS } from '../../lib/inbox/signal.ts';
import { useEventsRefresh } from '../../lib/use-events-refresh.ts';
import { Card, CardToolbar } from '../ui/card.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Pagination } from '../ui/pagination.tsx';
import { SearchField } from '../ui/search-field.tsx';
import { Select } from '../ui/select.tsx';
import { useToast } from '../ui/toast.tsx';
import { ContactsTable } from './contacts-table.tsx';

const ContactDrawer = dynamic(() => import('./contact-drawer.tsx').then((m) => m.ContactDrawer));

const DeleteContactModal = dynamic(() =>
  import('./delete-contact-modal.tsx').then((m) => m.DeleteContactModal),
);

const SEARCH_DELAY_MS = 300;

function ContactsToolbar({
  q,
  status,
  onChange,
}: {
  q: string;
  status: ContactFilters['status'];
  onChange: (change: Partial<ContactFilters>) => void;
}) {
  const t = useTranslations('contacts');
  const tStatus = useTranslations('common.status');
  const [value, setValue] = useState(q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setValue((v) => (v.trim() === q ? v : q)), [q]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const type = (next: string) => {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange({ q: next.trim() }), SEARCH_DELAY_MS);
  };

  return (
    <CardToolbar>
      <SearchField
        label={t('searchLabel')}
        placeholder={t('search')}
        value={value}
        onChange={type}
      />
      <Select
        size="sm"
        fit
        aria-label={t('status')}
        value={status}
        onValueChange={(next) => onChange({ status: next as ContactFilters['status'] })}
        options={[
          { value: '', label: t('allStatuses') },
          ...(['new', 'mql', 'sql', 'not_qualified'] as const).map((s) => ({
            value: s,
            label: tStatus(s),
          })),
        ]}
      />
    </CardToolbar>
  );
}

/**
 * Contacts (F4b S8, S9): one flush card (search toolbar, table, paging footer) and a profile drawer on `?contact=`.
 * The address is the state and the page refreshes on `/api/events` (30s). Nothing here filters or slices.
 */
export function ContactsScreen({
  projectId,
  data,
  filters,
  profile,
  contactId,
  contactMissing,
  pageClamped,
}: {
  projectId: string;
  data: ContactsPage;
  filters: ContactFilters;
  profile: ContactProfile | null;
  contactId: string | null;
  contactMissing: boolean;
  /** The address asked for a page past the end: `filters` already holds the last page; fix the address. */
  pageClamped: boolean;
}) {
  const t = useTranslations('contacts');
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  // The person whose row asked to be deleted (the open profile asks for itself).
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);

  const go = (change: Partial<ContactFilters> & { contact?: string | null }) =>
    start(() =>
      router.replace(`${pathname}${contactsSearch(filters, change, contactId)}`, { scroll: false }),
    );

  useEventsRefresh({
    intervalMs: SLOW_POLL_MS,
    paused: pending,
    acceptKinds: ['lead'],
    onRefresh: () => start(() => router.refresh()),
  });

  // Once per missing contact: after the replace the address no longer names it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a missing contact appears, not on every search change
  useEffect(() => {
    if (!contactMissing) return;
    toast(t('toast.gone'), { tone: 'error' });
    router.replace(`${pathname}${contactsSearch(filters, { contact: null }, contactId)}`, {
      scroll: false,
    });
  }, [contactMissing, contactId]);

  // The server already rendered the last page; make the address say so.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a clamp happens, not on every search change
  useEffect(() => {
    if (pageClamped)
      router.replace(`${pathname}${contactsSearch(filters, {}, contactId)}`, { scroll: false });
  }, [pageClamped]);

  const nothingYet = data.total === 0 && !filters.q && !filters.status;

  return (
    <>
      <Card flush fill>
        <ContactsToolbar q={filters.q} status={filters.status} onChange={go} />
        {data.rows.length === 0 ? (
          <EmptyState title={nothingYet ? t('empty.noneTitle') : t('empty.matchTitle')} />
        ) : (
          <ContactsTable
            rows={data.rows}
            hrefFor={(id) => `${pathname}${contactsSearch(filters, { contact: id }, contactId)}`}
            sort={{ sort: filters.sort, dir: filters.dir }}
            onSort={(s) => go({ sort: s.sort, dir: s.dir })}
            onDelete={setDeleting}
          />
        )}
        {data.rows.length > 0 ? (
          <Pagination
            page={filters.page}
            size={filters.size}
            total={data.total}
            shown={data.rows.length}
            hrefFor={(page) => `${pathname}${contactsSearch(filters, { page }, contactId)}`}
            onSizeChange={(size) => go({ size: size as ContactFilters['size'] })}
          />
        ) : null}
      </Card>
      {deleting ? (
        <DeleteContactModal
          open
          name={deleting.name}
          contactId={deleting.id}
          projectId={projectId}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            start(() => router.refresh());
          }}
        />
      ) : null}
      {profile ? (
        <ContactDrawer
          key={profile.contact.id}
          profile={profile}
          projectId={projectId}
          onClose={() => go({ contact: null })}
          onDeleted={() => go({ contact: null })}
        />
      ) : null}
    </>
  );
}
