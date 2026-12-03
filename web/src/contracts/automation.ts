// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';

// F12. Settings → Automation (SHARKX staff only: `automation.manage`). A client never receives these routes.
// Neither field is on `projectDetail`, so a client user never sees the switch or the reply window.
export const FIRST_REPLY_MINUTES_MIN = 1;
export const FIRST_REPLY_MINUTES_MAX = 240;

export const firstReplyMinutes = z
  .number()
  .int()
  .min(FIRST_REPLY_MINUTES_MIN)
  .max(FIRST_REPLY_MINUTES_MAX);

export const automationSettings = z.object({
  roundRobin: z.boolean(),
  firstReplyMinutes,
});
export const automationSettingsResponse = automationSettings;
export const saveAutomationSettingsRequest = automationSettings;

export type AutomationSettings = z.infer<typeof automationSettings>;
export type SaveAutomationSettingsRequest = z.infer<typeof saveAutomationSettingsRequest>;
