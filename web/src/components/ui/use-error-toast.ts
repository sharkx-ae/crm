'use client';

import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import type { ActionError } from '../../lib/action.ts';
import { useToast } from './toast.tsx';

/**
 * Shows a failed action as a short error toast (bottom inline end), never as text inside the form or the modal.
 * The wording is `ui.errorShort.<CODE>`: a few words. Sign-in and the other auth screens keep their inline messages.
 */
export function useErrorToast() {
  const { toast } = useToast();
  const t = useTranslations('ui.errorShort');
  // Stable between renders: callers put it in an effect's dependencies (the lead notes load), and a new function each
  // render would run that effect again after every state change it makes, without end.
  return useCallback(
    (error: ActionError) =>
      toast(
        error.code === 'RATE_LIMITED'
          ? t('RATE_LIMITED', { minutes: Math.max(1, Math.ceil((error.retryAfterSec ?? 60) / 60)) })
          : t(error.code),
        { tone: 'error' },
      ),
    [toast, t],
  );
}
