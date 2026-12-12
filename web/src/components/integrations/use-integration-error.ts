'use client';

import { useTranslations } from 'next-intl';
import type { ActionError } from '../../lib/action.ts';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/** The plain-words reasons a connect can be refused (api `details.reason`); anything else is the generic error toast. */
const REASONS = new Set([
  'platform_role',
  'not_configured',
  'denied',
  'code_expired',
  'page_role_missing',
  'no_pages',
  'subscribe_failed',
  'form_taken',
  'graph_unavailable',
  'signin_expired',
  'page_access_lost',
  'invalid_customer',
  'google_unavailable',
  'advertiser_missing',
  'tiktok_unavailable',
  'leads_permission_missing',
  'linkedin_account_missing',
  'linkedin_permission_missing',
  'linkedin_unavailable',
  'snapchat_org_admin_missing',
  'snapchat_unavailable',
  'snapchat_webhook_taken',
]);

export function useIntegrationError() {
  const generic = useErrorToast();
  const { toast } = useToast();
  const t = useTranslations('integrations');
  return (error: ActionError) => {
    const reason = error.details?.reason;
    if (typeof reason === 'string' && REASONS.has(reason)) {
      toast(t(`reason.${reason}`), { tone: 'error' });
      return;
    }
    generic(error);
  };
}
