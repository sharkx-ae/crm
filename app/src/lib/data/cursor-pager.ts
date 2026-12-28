import { ApiError } from '../api/error.ts';

// The cursors of a list the api pages with an opaque cursor (the inbox, a chat's messages, the conversion log). They are
// kept PER LIST KEY (M23-05): a slow answer for the list the person has already left (All, then Unread) writes into its
// own list's cursors, never into the one on screen, so scrolling down never asks for a page with another list's marker.
export type CursorPage<Row, Extra> = { rows: Row[]; nextCursor: string | null; extra: Extra };

type Book = { cursors: (string | undefined)[]; count: number };
const KEEP = 4; // lists remembered at a time; an older one starts again from page 1 anyway
const blank = (): Book => ({ cursors: [undefined], count: 0 });

export function createCursorPager() {
  const books = new Map<string, Book>();
  return {
    async fetch<Row, Extra>(
      key: string,
      page: number,
      load: (cursor: string | undefined) => Promise<CursorPage<Row, Extra>>,
    ) {
      let book = books.get(key) ?? blank();
      if (page === 1) {
        // The list moves to the end (the newest), but keeps its cursors until page 1 has answered: when a pull to refresh
        // fails, the pages on screen stay, and so must the place where they go on.
        books.delete(key);
        books.set(key, book);
        for (const old of [...books.keys()].slice(0, Math.max(0, books.size - KEEP))) {
          books.delete(old);
        }
      }
      const superseded = () => page > 1 && books.has(key) && books.get(key) !== book;
      let res: CursorPage<Row, Extra>;
      try {
        res = await load(book.cursors[page - 1]);
      } catch (error) {
        throw superseded() ? dropped() : error;
      }
      // A next page asked for before a refresh, answered after it, belongs to rows that are no longer on screen.
      if (superseded()) throw dropped();
      if (page === 1) {
        book = blank();
        if (books.has(key)) books.set(key, book);
      }
      book.cursors[page] = res.nextCursor ?? undefined;
      book.count += res.rows.length;
      return {
        rows: res.rows,
        // The list does not know a total: one more than it has while a next cursor exists.
        total: book.count + (res.nextCursor ? 1 : 0),
        more: res.nextCursor !== null,
        extra: res.extra,
      };
    },
  };
}

const dropped = () => new ApiError('INTERNAL', 0, { kind: 'stale' });
