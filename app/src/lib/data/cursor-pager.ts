// The cursors of a list the api pages with an opaque cursor (the inbox, a chat's messages). They are kept PER LIST KEY
// (M23-05): a slow answer for the list the person has already left (All, then Unread) writes into its own list's cursors,
// never into the one on screen, so scrolling down never asks for a page with another list's marker.
export type CursorPage<Row, Extra> = { rows: Row[]; nextCursor: string | null; extra: Extra };

type Book = { cursors: (string | undefined)[]; count: number };
const KEEP = 4; // lists remembered at a time; an older one starts again from page 1 anyway

export function createCursorPager() {
  const books = new Map<string, Book>();
  return {
    async fetch<Row, Extra>(
      key: string,
      page: number,
      load: (cursor: string | undefined) => Promise<CursorPage<Row, Extra>>,
    ) {
      if (page === 1) {
        books.delete(key);
        books.set(key, { cursors: [undefined], count: 0 });
        for (const old of [...books.keys()].slice(0, Math.max(0, books.size - KEEP))) {
          books.delete(old);
        }
      }
      const book = books.get(key) ?? { cursors: [undefined], count: 0 };
      const res = await load(book.cursors[page - 1]);
      book.cursors[page] = res.nextCursor ?? undefined;
      book.count += res.rows.length;
      return {
        rows: res.rows,
        // The list does not know a total: one more than it has while a next cursor exists.
        total: book.count + (res.nextCursor ? 1 : 0),
        extra: res.extra,
      };
    },
  };
}
