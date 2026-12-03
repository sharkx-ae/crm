import { type AutomationSettings, automationSettingsResponse } from '../../contracts/automation.ts';
import { apiCall } from '../api/client.ts';

export async function getAutomation(projectId: string): Promise<AutomationSettings> {
  return apiCall(automationSettingsResponse, `/projects/${projectId}/automation`);
}
