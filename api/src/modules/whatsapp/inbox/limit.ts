import { AppError, reportError } from '../../../lib/errors/index.ts';
import type { Rule } from '../../../lib/rate-limit/index.ts';
import { hit, rateKey, rules } from '../../../lib/rate-limit/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';

// A limiter error fails open. The report carries a code, never a search term or a phone.
export async function charge(
  userId: string,
  rule: Rule,
  kind: 'inbox-poll' | 'inbox-page' | 'inbox-search' | 'inbox-read' | 'wa-send',
): Promise<void> {
  try {
    const result = await withSystem(null, (tx) => hit(tx, rateKey(kind, userId), rule));
    if (!result.allowed)
      throw new AppError('RATE_LIMITED', { retryAfterSec: result.retryAfterSec });
  } catch (e) {
    if (e instanceof AppError) throw e;
    await reportError({ source: 'api', fingerprint: 'inbox:limiter', message: 'limiter' });
  }
}

export { rules };
