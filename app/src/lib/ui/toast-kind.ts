// A toast is a confirmation (a check and a Blue dot) or, for a call that failed, a problem (an alert icon, no dot): the
// text of an error must never wear the check of a success (M23-06). Meaning is never colour alone: the icon differs.
export type ToastKind = 'success' | 'error';

export const toastLook = (kind: ToastKind): { icon: 'check' | 'alert'; dot: boolean } =>
  kind === 'error' ? { icon: 'alert', dot: false } : { icon: 'check', dot: true };

/** A toast with nothing to say is not shown: an empty box with a check looks like a saved change (M23-49). */
export const hasText = (text: string): boolean => text.trim() !== '';
