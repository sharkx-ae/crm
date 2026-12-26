import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { createdAt, pk, tstz, updatedAt } from '../../db/schema/columns.ts';
import { actorKindEnum, leadStatusEnum, sourceEnum } from '../../db/schema/enums.ts';
import { projectRef } from '../../db/schema/refs.ts';
import { users } from '../auth/schema.ts';
import { contacts } from '../contacts/schema.ts';
import { integrations } from '../integrations/hub/schema.ts';
import { pipelineStages } from '../pipeline/schema.ts';

// First versions written by Alex in F1b from CONTRACTS §3; John owns them from here.
export const leads = pgTable(
  'leads',
  {
    id: pk(),
    projectId: projectRef(),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    source: sourceEnum('source').notNull(),
    externalId: text('external_id'),
    formId: text('form_id'),
    campaign: text('campaign'),
    // R18: what the lead asked for and when they are booked in, typed by staff in the edit form (null until then).
    services: text('services'),
    product: text('product'),
    appointmentAt: tstz('appointment_at'),
    answers: jsonb('answers').$type<Record<string, string>>().notNull().default({}),
    attribution: jsonb('attribution').$type<Record<string, string>>().notNull().default({}),
    status: leadStatusEnum('status').notNull().default('new'),
    statusSeq: integer('status_seq').notNull().default(0),
    reason: text('reason'),
    stageId: uuid('stage_id').references(() => pipelineStages.id, { onDelete: 'set null' }),
    // When the lead last MOVED to its stage (null until it is moved). The board lists a stage newest arrival first:
    // coalesce(stage_changed_at, created_at) desc, so a card dropped on a column lands on top of it.
    stageChangedAt: tstz('stage_changed_at'),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
    isTest: boolean('is_test').notNull().default(false),
    firstReplyAt: tstz('first_reply_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('leads_project_source_external').on(t.projectId, t.source, t.externalId),
    index('leads_project_created_idx').on(t.projectId, t.createdAt),
    index('leads_project_status_idx').on(t.projectId, t.status),
    index('leads_contact_idx').on(t.contactId),
    // The board lists a stage newest arrival first (a dropped card is on top): see stageChangedAt.
    index('leads_project_stage_created_idx')
      .on(t.projectId, t.stageId, t.createdAt.desc(), t.id.desc())
      .where(sql`${t.stageId} is not null`),
    index('leads_project_stage_order_idx')
      .on(
        t.projectId,
        t.stageId,
        sql`coalesce(${t.stageChangedAt}, ${t.createdAt}) desc`,
        t.id.desc(),
      )
      .where(sql`${t.isTest} = false`),
    index('leads_project_status_created_idx')
      .on(t.projectId, t.status, t.createdAt.desc(), t.id.desc())
      .where(sql`${t.isTest} = false`),
    index('leads_project_owner_created_idx')
      .on(t.projectId, t.ownerId, t.createdAt.desc())
      .where(sql`${t.isTest} = false`),
    index('leads_project_source_idx').on(t.projectId, t.source).where(sql`${t.isTest} = false`),
    index('leads_contact_open_idx')
      .on(t.contactId, t.createdAt.desc(), t.id.desc())
      .where(sql`${t.isTest} = false and ${t.status} <> 'not_qualified'`),
    index('leads_campaign_trgm_idx').using('gin', t.campaign.op('gin_trgm_ops')),
  ],
);

export const leadEvents = pgTable(
  'lead_events',
  {
    id: pk(),
    projectId: projectRef(),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    actorKind: actorKindEnum('actor_kind').notNull(),
    actorId: uuid('actor_id'),
    at: tstz('at').notNull().defaultNow(),
  },
  (t) => [
    index('lead_events_lead_idx').on(t.leadId, t.at),
    // ingestLead's replay check (F4a S1): was this (source, externalId) already merged into a lead of this client?
    index('lead_events_merged_external_idx')
      .on(t.projectId, sql`(${t.data}->>'source')`, sql`(${t.data}->>'externalId')`)
      .where(sql`${t.kind} = 'merged'`),
  ],
);

export const leadForms = pgTable(
  'lead_forms',
  {
    id: pk(),
    projectId: projectRef(),
    integrationId: uuid('integration_id')
      .notNull()
      .references(() => integrations.id, { onDelete: 'cascade' }),
    externalFormId: text('external_form_id').notNull(),
    name: text('name').notNull(),
    mapping: jsonb('mapping').$type<Record<string, string>>().notNull().default({}),
    // Exact browser Origin values (scheme + host + port). Empty until the snippet step saves at least one.
    origins: text('origins').array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAt(),
  },
  (t) => [
    unique('lead_forms_integration_form').on(t.integrationId, t.externalFormId),
    // Public lookup is by key alone. Platform ids and our 43-char keys are globally unique.
    unique('lead_forms_external_form_id_unique').on(t.externalFormId),
  ],
);

// Internal notes: visible to SHARKX staff only, never to clients.
export const notes = pgTable(
  'notes',
  {
    id: pk(),
    projectId: projectRef(),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    text: text('text').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('notes_lead_idx').on(t.leadId, t.createdAt)],
);

export const qualificationSettings = pgTable(
  'qualification_settings',
  {
    id: pk(),
    projectId: projectRef(),
    mqlDefinition: text('mql_definition').notNull().default(''),
    sqlDefinition: text('sql_definition').notNull().default(''),
    reasons: text('reasons')
      .array()
      .notNull()
      .default(
        sql`ARRAY['No budget','Wrong location','Not interested','Unreachable','Duplicate']::text[]`,
      ),
  },
  (t) => [unique('qualification_settings_project').on(t.projectId)],
);

// L7: what a deleted lead leaves behind so a source that reads it again (a poll's overlap, a provider
// retry) does not bring it back (not a CSV uploaded again: its ids carry the upload's id). One row per (source, external
// id) the lead held: its own and every merged submission; kept for good, a few bytes each.
// No foreign keys: the lead and maybe the contact are gone. Clients read nothing (client_access none).
export const deletedLeadKeys = pgTable(
  'deleted_lead_keys',
  {
    id: pk(),
    projectId: projectRef(),
    source: sourceEnum('source').notNull(),
    externalId: text('external_id').notNull(),
    leadId: uuid('lead_id').notNull(),
    contactId: uuid('contact_id').notNull(),
    deletedAt: tstz('deleted_at').notNull().defaultNow(),
  },
  (t) => [
    unique('deleted_lead_keys_project_source_external').on(t.projectId, t.source, t.externalId),
  ],
);
