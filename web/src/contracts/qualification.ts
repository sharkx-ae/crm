// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';

// F10b. Settings → Lead qualification (SHARKX staff only: `qualification.manage`). A client never receives these routes;
// it reads the same values through the lead detail (F4b).
export const QUALIFICATION_REASONS_MAX = 20;
export const QUALIFICATION_REASON_MAX_LENGTH = 60;
export const QUALIFICATION_DEFINITION_MAX_LENGTH = 500;

export const qualificationDefinition = z.string().trim().max(QUALIFICATION_DEFINITION_MAX_LENGTH);
export const qualificationReason = z
  .string()
  .trim()
  .min(1)
  .max(QUALIFICATION_REASON_MAX_LENGTH);
// At least one reason, unique ignoring case.
export const qualificationReasons = z
  .array(qualificationReason)
  .min(1)
  .max(QUALIFICATION_REASONS_MAX)
  .refine((list) => new Set(list.map((r) => r.toLowerCase())).size === list.length, {
    message: 'duplicate_reason',
  });

export const qualificationSettings = z.object({
  mqlDefinition: qualificationDefinition,
  sqlDefinition: qualificationDefinition,
  reasons: qualificationReasons,
});
export const qualificationResponse = qualificationSettings;
export const saveQualificationRequest = qualificationSettings.extend({ projectId: z.uuid() });

export type QualificationSettings = z.infer<typeof qualificationSettings>;
export type SaveQualificationRequest = z.infer<typeof saveQualificationRequest>;
