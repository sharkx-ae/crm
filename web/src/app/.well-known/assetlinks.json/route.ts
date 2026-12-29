import { androidFingerprintsOf, getWebEnv } from '../../../lib/env.ts';

// M20 S1: tells Android that the phone app belongs to this domain. Which paths the app may open is in its own manifest.
// No sign-in, no redirect; 404 until the fingerprints are set.
export const dynamic = 'force-dynamic';

export function GET(): Response {
  const fingerprints = androidFingerprintsOf(getWebEnv());
  if (!fingerprints) return new Response(null, { status: 404 });
  return Response.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'ae.sharkx.yancrm',
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ]);
}
