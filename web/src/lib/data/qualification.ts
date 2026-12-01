import {
  type QualificationSettings,
  qualificationResponse,
} from '../../contracts/qualification.ts';
import { apiCall } from '../api/client.ts';

export async function getQualification(projectId: string): Promise<QualificationSettings> {
  return apiCall(qualificationResponse, `/projects/${projectId}/qualification`);
}
