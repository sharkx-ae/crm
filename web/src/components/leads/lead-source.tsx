import { useTranslations } from 'next-intl';
import type { Source } from '../../contracts/common.ts';
import { channelOf } from '../../lib/leads/channel.ts';
import { UserText } from '../ui/bidi.tsx';
import { SourceBadge, SourceMark } from './source-badge.tsx';

/**
 * The Source cell. A website-form lead that arrived from an ad shows the ad platform ("Google Ads") with its mark and
 * keeps "Website form" under it, so the integration that received it is still visible. Every other lead shows its
 * source as before.
 */
export function LeadSource({
  source,
  answers,
}: {
  source: Source;
  answers: Record<string, string>;
}) {
  const tSource = useTranslations('common.source');
  const tChannel = useTranslations('leads.channel');
  const channel = channelOf(source, answers);
  if (!channel) return <SourceBadge source={source} label={tSource(source)} />;

  const name = channel.kind === 'other' ? null : tChannel(channel.kind);
  return (
    <span className="inline-flex items-center gap-2">
      <SourceMark source={channel.kind === 'other' ? source : channel.kind} />
      <span className="flex min-w-0 flex-col leading-snug">
        <span className="whitespace-nowrap">
          {name ?? <UserText>{channel.kind === 'other' ? channel.name : ''}</UserText>}
        </span>
        <span className="whitespace-nowrap text-label text-role-ink-muted">{tSource(source)}</span>
      </span>
    </span>
  );
}
