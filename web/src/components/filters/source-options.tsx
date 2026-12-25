import { type Source, source as sourceEnum } from '../../contracts/common.ts';
import { SourceMark } from '../leads/source-badge.tsx';
import type { SelectOption } from '../ui/select.tsx';

/** Every lead source with its platform mark, after an "All sources" row, for the Source filter. */
export function sourceOptions(allLabel: string, label: (source: Source) => string): SelectOption[] {
  return [
    { value: '', label: allLabel },
    ...sourceEnum.options.map((s) => ({
      value: s,
      label: label(s),
      icon: <SourceMark source={s === 'google' ? 'googleAds' : s} size={20} />,
    })),
  ];
}
