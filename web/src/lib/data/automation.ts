import {
  type AutomationRulesResponse,
  type AutomationSettings,
  automationRulesResponse,
  automationSettingsResponse,
} from '../../contracts/automation.ts';
import { apiCall } from '../api/client.ts';

export async function getAutomation(projectId: string): Promise<AutomationSettings> {
  return apiCall(automationSettingsResponse, `/projects/${projectId}/automation`);
}

export async function getAutomationRules(projectId: string): Promise<AutomationRulesResponse> {
  return apiCall(automationRulesResponse, `/projects/${projectId}/automation/rules`);
}
