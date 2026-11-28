// F3b (plan D1, §4.1): which module processes which webhook `object`. The webhooks module knows nothing about
// WhatsApp: each owner registers its handler at worker start (F3b: `whatsapp_business_account`; F5 later: `page`).
// An object with no handler is closed with a reason, so the table cannot grow with rows nobody will ever read.

export type ObjectContext = {
  /** When Meta's delivery reached us: the fallback for a message with no usable timestamp. */
  receivedAt: Date;
  /** Extends the row's lease; call after every unit of work (plan §5.1 step 4). */
  heartbeat: () => Promise<void>;
};

export type ObjectResult = {
  /** Clients the row wrote to; the row's `project_id` is set only when this is exactly one. */
  projectIds: string[];
  /** Reason codes for the row's `error` column (never a phone number, name or text). */
  errors: string[];
  /** Integers by name, for the job's log line. */
  counts: Record<string, number>;
};

export type ObjectHandler = (payload: unknown, ctx: ObjectContext) => Promise<ObjectResult>;

export const objectHandlers = new Map<string, ObjectHandler>();

export function registerObjectHandler(object: string, handler: ObjectHandler): void {
  objectHandlers.set(object, handler);
}
