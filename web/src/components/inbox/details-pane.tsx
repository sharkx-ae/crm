'use client';

import { useTranslations } from 'next-intl';
import type { InboxChat } from '../../contracts/inbox.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { MarkControl } from '../leads/mark-control.tsx';
import { IconButton } from '../ui/button.tsx';

export function DetailsPane({
  chat,
  projectId,
  showBack,
  onBack,
}: {
  chat: InboxChat | null;
  projectId: string;
  showBack: boolean;
  onBack: () => void;
}) {
  const t = useTranslations('inbox.details');
  const tThread = useTranslations('inbox.thread');
  const label = chat?.contactName?.trim() || chat?.contactPhoneDisplay || '';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-2 border-sx-border border-b px-4 py-3">
        {showBack ? (
          <IconButton
            label={tThread('back')}
            icon="left"
            onClick={onBack}
            className="rtl:rotate-180"
          />
        ) : null}
        <h2 className="font-heading text-body text-sx-black">{t('title')}</h2>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {!chat ? null : (
          <section>
            <h3 className="mb-2.5 font-label text-body">{t('qualification')}</h3>
            {chat.lead ? (
              <>
                <MarkControl
                  size="lg"
                  projectId={projectId}
                  lead={{
                    id: chat.lead.id,
                    label,
                    status: chat.lead.status,
                  }}
                />
                <p className="mt-3">
                  <Link
                    href={`/p/${projectId}/leads?lead=${chat.lead.id}`}
                    className="font-label text-sx-red underline-offset-2 hover:underline focus-visible:outline-3 focus-visible:outline-sx-red"
                  >
                    {t('openLead')}
                  </Link>
                </p>
              </>
            ) : (
              <p className="text-sx-muted">{t('noLead')}</p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
