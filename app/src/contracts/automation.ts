// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { iso, leadStatus, source } from './common.ts';
import { taskTitle } from './tasks.ts';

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

// F12 Tier 2. One trigger, the one condition it needs, and exactly one action.
// `sources` is a non-empty list so the later source picker can send several without a new shape.
// The Tier 2 builder sends one. Kind `rule` is a staff bell only (not a client kind).
export const RULE_HOURS_MIN = 1;
export const RULE_HOURS_MAX = 168;

export const ruleHours = z.number().int().min(RULE_HOURS_MIN).max(RULE_HOURS_MAX);

const uniqueSources = z
  .array(source)
  .min(1)
  .max(source.options.length)
  .refine((list) => new Set(list).size === list.length, 'duplicate_source');

export const ruleAction = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('assign') }),
  z.object({ kind: z.literal('notify') }),
  z.object({ kind: z.literal('create_task'), title: taskTitle }),
  z.object({ kind: z.literal('move_stage'), stageId: z.uuid() }),
]);

const oneAction = z.tuple([ruleAction]);

const newLeadConditions = z.object({ sources: uniqueSources }).strict();
const noReplyConditions = z.object({ minutes: firstReplyMinutes }).strict();
const statusConditions = z.object({ status: leadStatus }).strict();
const unreviewedConditions = z.object({ hours: ruleHours }).strict();

function ruleShape<E extends z.ZodType>(enabled: E) {
  return [
    z.object({
      trigger: z.literal('new_lead'),
      conditions: newLeadConditions,
      actions: oneAction,
      enabled,
    }),
    z.object({
      trigger: z.literal('no_reply'),
      conditions: noReplyConditions,
      actions: oneAction,
      enabled,
    }),
    z.object({
      trigger: z.literal('status_changed'),
      conditions: statusConditions,
      actions: oneAction,
      enabled,
    }),
    z.object({
      trigger: z.literal('unreviewed'),
      conditions: unreviewedConditions,
      actions: oneAction,
      enabled,
    }),
  ] as const;
}

export const createAutomationRuleRequest = z.discriminatedUnion(
  'trigger',
  ruleShape(z.boolean().default(true)),
);

const stored = {
  id: z.uuid(),
  runCount: z.number().int().min(0),
  createdAt: iso,
};
const storedShape = ruleShape(z.boolean());

export const automationRule = z.discriminatedUnion('trigger', [
  storedShape[0].extend(stored),
  storedShape[1].extend(stored),
  storedShape[2].extend(stored),
  storedShape[3].extend(stored),
]);

export const automationRulesResponse = z.object({
  rules: z.array(automationRule),
});

// A toggle sends only `enabled`. An edit sends the same body as create.
export const patchAutomationRuleRequest = z.union([
  z.object({ enabled: z.boolean() }).strict(),
  createAutomationRuleRequest,
]);

export type RuleAction = z.infer<typeof ruleAction>;
export type CreateAutomationRuleRequest = z.infer<typeof createAutomationRuleRequest>;
export type AutomationRule = z.infer<typeof automationRule>;
export type AutomationRulesResponse = z.infer<typeof automationRulesResponse>;
export type PatchAutomationRuleRequest = z.infer<typeof patchAutomationRuleRequest>;
