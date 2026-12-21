import { useTranslations } from 'next-intl';
import type { Source } from '../../contracts/common.ts';
import { otherChannelOf } from '../../lib/leads/channel.ts';
import { UserText } from '../ui/bidi.tsx';
import { SourceBadge, SourceMark } from './source-badge.tsx';

/**
 * The Source cell. The api sends a lead's effective source, so a website-form lead from a Snapchat ad already arrives as
 * Snapchat and shows like any other. A website lead whose `utm_source` is not one of ours shows that name as typed,
 * with "Website form" under it. A website lead with no tracking value at all shows as Organic.
 */
export function LeadSource({
  source,
  answers,
}: {
  source: Source;
  answers: Record<string, string>;
}) {
  const t = useTranslations('leads');
  const tSource = useTranslations('common.source');
  const other = otherChannelOf(source, answers);
  if (!other) return <SourceBadge source={source} label={tSource(source)} />;

  return (
    <span className="inline-flex items-center gap-2">
      <SourceMark source={source} />
      <span className="flex min-w-0 flex-col leading-snug">
        <span className="whitespace-nowrap">
          <UserText>{other}</UserText>
        </span>
        <span className="whitespace-nowrap text-label text-role-ink-muted">{t('viaWebsite')}</span>
      </span>
    </span>
  );
}
