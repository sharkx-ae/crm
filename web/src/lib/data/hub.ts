import {
  type ConnectionsResponse,
  connectionsResponse,
  type HubResponse,
  hubResponse,
} from '../../contracts/hub.ts';
import { apiCall } from '../api/client.ts';

export async function getHub(projectId: string): Promise<HubResponse> {
  return apiCall(hubResponse, `/projects/${projectId}/integrations`);
}

export async function getConnections(attention: 'needs' | 'all'): Promise<ConnectionsResponse> {
  return apiCall(connectionsResponse, `/connections?attention=${attention}`);
}
