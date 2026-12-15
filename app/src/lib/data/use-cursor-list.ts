import { useRef } from 'react';
import { usePagedList } from './use-paged-list.ts';

type Page<Row, Extra> = { rows: Row[]; nextCursor: string | null; extra: Extra };

/**
 * A list the api pages with an opaque cursor (the inbox, a chat's messages) on top of usePagedList: page 1 starts
 * without a cursor, each answer's `nextCursor` is the next page's. The list does not know a total, so it reports one
 * more than it has while a next cursor exists.
 */
export function useCursorList<Row extends { id: string }, Extra>(
  key: string,
  load: (cursor: string | undefined) => Promise<Page<Row, Extra>>,
) {
  const cursors = useRef<(string | undefined)[]>([undefined]);
  const count = useRef(0);
  return usePagedList<Row, Extra>(key, async (page) => {
    if (page === 1) {
      cursors.current = [undefined];
      count.current = 0;
    }
    const res = await load(cursors.current[page - 1]);
    cursors.current[page] = res.nextCursor ?? undefined;
    count.current += res.rows.length;
    return {
      rows: res.rows,
      total: count.current + (res.nextCursor ? 1 : 0),
      extra: res.extra,
    };
  });
}
