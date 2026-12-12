import {
  type BoardQuery,
  type BoardResponse,
  boardResponse,
  type StagesResponse,
  stagesResponse,
} from '../../contracts/pipeline.ts';
import { apiCall } from '../api/client.ts';

export async function getStages(projectId: string): Promise<StagesResponse> {
  return apiCall(stagesResponse, `/projects/${projectId}/stages`);
}

export async function getBoard(projectId: string, filter: BoardQuery = {}): Promise<BoardResponse> {
  const query = new URLSearchParams(
    Object.entries(filter).filter((e): e is [string, string] => Boolean(e[1])),
  ).toString();
  return apiCall(boardResponse, `/projects/${projectId}/pipeline${query ? `?${query}` : ''}`);
}
