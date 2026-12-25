'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import type { LeadStatus } from '../../contracts/common.ts';
import type { ActionError } from '../../lib/action.ts';
import { leadReasons, markLead } from '../../lib/actions/leads.ts';
import { cx } from '../../lib/cx.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { useToast } from '../ui/toast.tsx';
import { useLeadPatch } from './lead-overlay.tsx';
import { ReasonModal } from './reason-modal.tsx';
import { usePauseRefresh } from './refresh-pause.tsx';

export type MarkTarget = { id: string; label: string; status: LeadStatus };
type Mark = Exclude<LeadStatus, 'new'>;

const RING =
  'focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-role-accent';
const ON: Record<LeadStatus, string> = {
  new: 'bg-role-line font-heading',
  mql: 'bg-yan-blue font-heading text-yan-void',
  sql: 'bg-yan-violet font-heading text-yan-void',
  not_qualified: 'bg-role-danger font-heading text-role-on-accent',
};
const DOT: Record<LeadStatus, string> = {
  new: 'bg-role-ink-faint',
  mql: 'bg-yan-blue',
  sql: 'bg-yan-violet',
  not_qualified: 'bg-role-danger',
};

/**
 * The qualification buttons (mockup `segmark`): New (never a target), MQL, SQL, Not qualified. `inline` is the
 * table's short form without New. Not qualified asks for a reason from the client's list first. Reused by the
 * client overview (F13a). `reasons` is known inside the drawer; a table row loads them when asked.
 */
export function MarkControl({
  lead,
  projectId,
  reasons,
  size = 'md',
  inline = false,
  segmented = false,
  tourAnchor = false,
}: {
  lead: MarkTarget;
  projectId: string;
  reasons?: readonly string[];
  size?: 'md' | 'lg';
  inline?: boolean;
  /** The chat header's look: soft pills with a colour dot on one track, without New. The chosen one is filled. */
  segmented?: boolean;
  /** The first waiting lead carries the tour's mark target. */
  tourAnchor?: boolean;
}) {
  const t = useTranslations('leads');
  const tStatus = useTranslations('common.status');
  const tErr = useTranslations('errors');
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<readonly string[] | null>(null);
  // Saving is a plain counter, not a transition: the buttons stay usable while the page refresh lands.
  const [saving, setSaving] = useState(0);
  usePauseRefresh(pending || saving > 0);
  const overlay = useLeadPatch();

  const fail = (error: ActionError) =>
    toast(tErr(error.code, { minutes: Math.max(1, Math.ceil((error.retryAfterSec ?? 60) / 60)) }), {
      tone: 'error',
    });

  const submit = async (to: Mark, reason?: string) => {
    // Shown at once; put back if the server says no.
    overlay.patch(lead.id, lead.status, { status: to, reason: reason ?? null });
    setOpen(false);
    setSaving((n) => n + 1);
    try {
      const res = await markLead({ projectId, leadId: lead.id, to, reason });
      if (!res.ok) {
        overlay.revert(lead.id);
        if (to === 'not_qualified') setOpen(true);
        return fail(res.error);
      }
      const marked = t('toast.marked', { name: lead.label, status: tStatus(to) });
      // Only staff see the outbox: it is the agency's feed to the ad platforms.
      toast(
        res.data.view === 'staff' && res.data.outboxQueued > 0
          ? `${marked} ${t('toast.sent')}`
          : marked,
      );
      router.refresh();
    } finally {
      setSaving((n) => n - 1);
    }
  };

  const askReason = () => {
    const known = reasons ?? loaded;
    if (known) return setOpen(true);
    start(async () => {
      const res = await leadReasons({ projectId, leadId: lead.id });
      if (!res.ok) return fail(res.error);
      setLoaded(res.data);
      setOpen(true);
    });
  };

  const choose = (to: Mark) => {
    if (to === 'not_qualified') return askReason();
    if (to !== lead.status) void submit(to);
  };

  const buttons: LeadStatus[] =
    inline || segmented ? ['mql', 'sql', 'not_qualified'] : ['new', 'mql', 'sql', 'not_qualified'];

  return (
    <>
      <fieldset
        data-tour={tourAnchor ? 'leads.mark' : undefined}
        className={cx(
          'm-0 inline-flex min-w-0 max-w-full rounded-field',
          segmented
            ? 'gap-1 border-0 bg-role-hover p-1'
            : 'overflow-hidden border border-role-line-strong bg-role-panel p-0',
        )}
      >
        <legend className="sr-only">{t('mark.group')}</legend>
        {buttons.map((s) => {
          const on = !inline && lead.status === s;
          return (
            <button
              key={s}
              type="button"
              disabled={s === 'new' || pending}
              aria-pressed={inline ? undefined : on}
              aria-label={
                s === 'new' ? undefined : t('mark.markAs', { name: lead.label, status: tStatus(s) })
              }
              onClick={() => s !== 'new' && choose(s)}
              className={cx(
                'cursor-pointer whitespace-nowrap text-label disabled:cursor-default',
                RING,
                segmented
                  ? cx(
                      'inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 font-heading text-role-ink transition-colors duration-150 rail:px-3 pointer-coarse:h-11',
                      on ? 'bg-role-raised' : 'hover:bg-role-hover',
                    )
                  : cx(
                      'px-3 font-label not-first:border-s not-first:border-role-line-strong disabled:opacity-100',
                      size === 'lg' ? 'h-[38px] px-4 text-body' : 'h-[30px]',
                      on
                        ? ON[s]
                        : cx(
                            'hover:bg-role-hover',
                            s === 'new' ? 'text-role-ink-muted' : 'text-role-ink',
                          ),
                    ),
                pending && 'opacity-60',
              )}
            >
              {segmented ? (
                <span
                  aria-hidden="true"
                  className={cx('size-[7px] flex-none rounded-full', DOT[s])}
                />
              ) : null}
              {tStatus(s)}
            </button>
          );
        })}
      </fieldset>
      <ReasonModal
        open={open}
        onOpenChange={setOpen}
        leadLabel={lead.label}
        reasons={reasons ?? loaded ?? []}
        pending={pending || saving > 0}
        onConfirm={(reason) => void submit('not_qualified', reason)}
      />
    </>
  );
}
