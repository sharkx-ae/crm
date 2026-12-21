import { AppError, reportError } from '../errors/index.ts';
import { hit, rateKey, rules } from '../rate-limit/index.ts';
import { withSystem } from '../tenant/index.ts';

// M7.1 finding 1: a general per-address cap on the phone's authenticated routes (sign-in already has its own). Counted
// before the session is resolved, so a flood of bad tokens costs the sender as much as good ones. The address is the
// socket's (a mobile route never trusts x-client-ip). A limiter error fails open and reports a code, never the address.
export async function chargeMobileAddress(ip: string): Promise<void> {
  try {
    const result = await withSystem(null, (tx) =>
      hit(tx, rateKey('mobile-address', ip), rules.mobileAddress),
    );
    if (!result.allowed) {
      throw new AppError('RATE_LIMITED', { retryAfterSec: result.retryAfterSec });
    }
  } catch (e) {
    if (e instanceof AppError) throw e;
    await reportError({ source: 'api', fingerprint: 'mobile:limiter', message: 'limiter' });
  }
}
