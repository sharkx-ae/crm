// Which files the app may delete after use: only those in its own cache folder (a copy the pickers made), never the
// person's original (M23-14).

/** Is `uri` a file inside the folder `folderUri`? Compares whole path pieces, so a sibling with the same start is not. */
export function isInside(folderUri: string, uri: string): boolean {
  const folder = folderUri.endsWith('/') ? folderUri : `${folderUri}/`;
  return uri.startsWith(folder) && !uri.slice(folder.length).split('/').includes('..');
}
