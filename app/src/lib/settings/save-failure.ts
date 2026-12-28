/**
 * What follows a failed save. `stale`: the session changed, so nothing is said. A screen that was left says it in an
 * alert; a 404 goes back to the list; everything else stays on the screen with what was typed.
 */
export function saveFailure(
  stale: boolean,
  status: number | undefined,
  open: boolean,
): 'nothing' | 'alert' | 'back' | 'stay' {
  if (stale) return 'nothing';
  if (!open) return 'alert';
  return status === 404 ? 'back' : 'stay';
}
