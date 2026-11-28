import {
  type BoardResponse,
  boardResponse,
  type StagesResponse,
  stagesResponse,
} from '../../contracts/pipeline.ts';
import { apiCall } from '../api/client.ts';

export async function getStages(projectId: string): Promise<StagesResponse> {
  return apiCall(stagesResponse, `/projects/${projectId}/stages`);
}

export async function getBoard(projectId: string): Promise<BoardResponse> {
  return apiCall(boardResponse, `/projects/${projectId}/pipeline`);
}
