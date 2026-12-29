// The Leads search box and the query it feeds (M23-24). The list searches the TRIMMED words, but the box keeps what the
// person typed: writing the trimmed words back would eat the space after a word ("anna " -> "anna") and make a second
// word impossible to start.

/** The words to search for: what is typed, without the spaces at both ends. */
export const searchWords = (typed: string) => typed.trim();

/** Does the list still have to be told about the typed text? (Its words differ from what the list already has.) */
export const needsQuery = (typed: string, q: string) => searchWords(typed) !== q;

/**
 * What the box should show once the list's query is `q`. Unchanged when the box already stands for `q` (typing with a
 * trailing space); `q` itself when it was changed from outside (Clear, a tap from Overview or Reports).
 */
export const boxAfterQuery = (typed: string, q: string) => (searchWords(typed) === q ? typed : q);
