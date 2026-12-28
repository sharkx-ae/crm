import { oauthCompleteResponse, startConnectResponse } from '../../contracts/hub.ts';
import type { SetupPlatform } from '../integrations/setup.ts';
import type { ApiClient } from './client.ts';

/** M16 S2. Spread into `createEndpoints`. The code and the state travel in the body, never in an address. */
export const signInEndpoints = (client: ApiClient) => ({
  startSignIn: (projectId: string, platform: SetupPlatform) =>
    client.request(
      startConnectResponse,
      `/projects/${projectId}/integrations/${platform}/connect`,
      { body: { projectId } },
    ),
  completeSignIn: (
    platform: SetupPlatform,
    body: { state: string; code?: string; error?: string },
  ) => client.request(oauthCompleteResponse, `/oauth/${platform}/complete`, { body }),
});
