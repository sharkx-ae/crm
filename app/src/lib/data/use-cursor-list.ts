import { useRef } from 'react';
import { type CursorPage, createCursorPager } from './cursor-pager.ts';
import { usePagedList } from './use-paged-list.ts';

/**
 * A list the api pages with an opaque cursor (the inbox, a chat's messages) on top of usePagedList: page 1 starts
 * without a cursor, each answer's `nextCursor` is the next page's. The cursors are kept per list key (see cursor-pager).
 */
export function useCursorList<Row extends { id: string }, Extra>(
  key: string,
  load: (cursor: string | undefined) => Promise<CursorPage<Row, Extra>>,
) {
  const pager = useRef(createCursorPager()).current;
  return usePagedList<Row, Extra>(key, (page) => pager.fetch(key, page, load));
}
