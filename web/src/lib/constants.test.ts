import { describe, expect, it } from 'vitest';
import { knownAuditActions } from '../contracts/audit.ts';
import {
  FIRST_REPLY_MINUTES_MAX,
  FIRST_REPLY_MINUTES_MIN,
  RULE_HOURS_MAX,
  RULE_HOURS_MIN,
} from '../contracts/automation.ts';
import { LOCALE_IN_URL, leadStatus, PAGE_SIZES, source } from '../contracts/common.ts';
import { contactSort } from '../contracts/contacts.ts';
import { inboxTab } from '../contracts/inbox.ts';
import { leadSort, leadTab, mappingTarget } from '../contracts/leads.ts';
import { projectCity } from '../contracts/projects.ts';
import {
  QUALIFICATION_DEFINITION_MAX_LENGTH,
  QUALIFICATION_REASON_MAX_LENGTH,
  QUALIFICATION_REASONS_MAX,
} from '../contracts/qualification.ts';
import { actionRoles } from '../contracts/session.ts';
import {
  TICKET_MESSAGE_MAX,
  TICKET_SUBJECT_MAX,
  TICKET_SUBJECT_MIN,
  ticketStatus,
} from '../contracts/tickets.ts';
import { waSignupEvent } from '../contracts/whatsapp.ts';
import * as C from './constants.ts';

describe('constants mirror contracts (Zod-free client bundle)', () => {
  it('matches every enum tuple and constant in contracts', () => {
    expect(C.LOCALE_IN_URL).toBe(LOCALE_IN_URL);
    expect(C.PAGE_SIZES).toEqual(PAGE_SIZES);
    expect(C.SOURCES).toEqual(source.options);
    expect(C.LEAD_STATUSES).toEqual(leadStatus.options);
    expect(C.LEAD_TABS).toEqual(leadTab.options);
    expect(C.LEAD_SORTS).toEqual(leadSort.options);
    expect(C.CONTACT_SORTS).toEqual(contactSort.options);
    expect(C.INBOX_TABS).toEqual(inboxTab.options);
    expect(C.PROJECT_CITIES).toEqual(projectCity.options);
    expect(C.MAPPING_TARGETS).toEqual(mappingTarget.options);
    expect(C.WA_SIGNUP_EVENTS).toEqual(waSignupEvent.options);
    expect(C.KNOWN_AUDIT_ACTIONS).toEqual(knownAuditActions);
    expect(C.FIRST_REPLY_MINUTES_MIN).toBe(FIRST_REPLY_MINUTES_MIN);
    expect(C.FIRST_REPLY_MINUTES_MAX).toBe(FIRST_REPLY_MINUTES_MAX);
    expect(C.RULE_HOURS_MIN).toBe(RULE_HOURS_MIN);
    expect(C.RULE_HOURS_MAX).toBe(RULE_HOURS_MAX);
    expect(C.QUALIFICATION_REASONS_MAX).toBe(QUALIFICATION_REASONS_MAX);
    expect(C.QUALIFICATION_REASON_MAX_LENGTH).toBe(QUALIFICATION_REASON_MAX_LENGTH);
    expect(C.QUALIFICATION_DEFINITION_MAX_LENGTH).toBe(QUALIFICATION_DEFINITION_MAX_LENGTH);
    expect(C.TICKET_STATUSES).toEqual(ticketStatus.options);
    expect(C.TICKET_SUBJECT_MIN).toBe(TICKET_SUBJECT_MIN);
    expect(C.TICKET_SUBJECT_MAX).toBe(TICKET_SUBJECT_MAX);
    expect(C.TICKET_MESSAGE_MAX).toBe(TICKET_MESSAGE_MAX);
    expect(C.actionRoles).toEqual(actionRoles);
  });
});
