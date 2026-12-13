// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { describe, expect, it } from 'vitest';
import { knownAuditActions } from './audit.ts';
import { waSyncState } from './common.ts';
import { recordMessageResult } from './functions.ts';
import { emailTemplate, jobs } from './jobs.ts';
import {
  waChatMessage,
  waChatSummary,
  waChatsPage,
  waHealthReason,
  waNumber,
  waThreadPage,
} from './whatsapp.ts';

const U = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-11-28T10:00:00.000Z';

const summary = {
  conversationId: U,
  numberId: U,
  numberLabel: null,
  contactId: U,
  contactName: null,
  contactPhone: '+971500000001',
  lastMessageAt: NOW,
  lastInboundAt: NOW,
  lastOutboundAt: null,
  lastPreview: null,
  lastType: 'image',
  lead: null,
  numberHealth: 'connected',
};

describe('F3b contract additions', () => {
  it('waSyncState has declined', () => {
    expect(waSyncState.options).toContain('declined');
  });

  it('recordMessage can return no lead (history, business-first chat)', () => {
    expect(recordMessageResult.parse({ messageId: U, duplicate: false, leadId: null }).leadId).toBe(
      null,
    );
    expect(
      recordMessageResult.safeParse({ messageId: U, duplicate: false, leadId: U }).success,
    ).toBe(true);
  });

  it('waNumber carries health, a reason code and needsReconnect', () => {
    const base = {
      id: U,
      phoneE164: '+971500000001',
      label: null,
      syncState: 'declined',
      syncPct: 0,
      onboardedAt: NOW,
      health: 'needs_attention',
      healthReason: 'inactivity',
      needsReconnect: true,
    };
    expect(waNumber.safeParse(base).success).toBe(true);
    expect(waNumber.safeParse({ ...base, healthReason: 'whatever' }).success).toBe(false);
    expect(waNumber.safeParse({ ...base, health: undefined }).success).toBe(false);
    expect(waHealthReason.options).toHaveLength(14);
    expect(waHealthReason.options).toContain('disconnected_by_user');
  });

  it('chat read shapes are strict: no owner, stage, notes or wamid can ride along', () => {
    expect(waChatSummary.safeParse(summary).success).toBe(true);
    for (const extra of ['ownerId', 'stageId', 'notes', 'waMessageId', 'wabaId']) {
      expect(waChatSummary.safeParse({ ...summary, [extra]: 'x' }).success, extra).toBe(false);
    }
    const message = {
      id: U,
      direction: 'in',
      origin: 'history',
      type: 'text',
      text: 'hi',
      ts: NOW,
    };
    expect(waChatMessage.safeParse(message).success).toBe(true);
    expect(waChatMessage.safeParse({ ...message, waMessageId: 'wamid.x' }).success).toBe(false);
    expect(waChatsPage.safeParse({ chats: [summary], nextCursor: null }).success).toBe(true);
    expect(waThreadPage.safeParse({ messages: [message], nextCursor: 'c' }).success).toBe(true);
  });

  it('adds the connection_issue template, the meta.sweep job and the two wa_number audit actions', () => {
    expect(emailTemplate.options).toContain('connection_issue');
    expect(jobs['meta.sweep'].safeParse({}).success).toBe(true);
    expect(jobs['wa.history.sync'].safeParse({ numberId: U }).success).toBe(true);
    expect(knownAuditActions).toEqual(
      expect.arrayContaining(['wa_number.sync_changed', 'wa_number.health_changed']),
    );
  });
});
