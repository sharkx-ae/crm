import { and, eq } from 'drizzle-orm';
import type { StaffLeadRow, UpdateLeadRequest } from '../../contracts/leads.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { emitChange, type Tx, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/index.ts';
import {
  type ContactDetailsPatch,
  normaliseEmail,
  updateContactDetails,
} from '../contacts/index.ts';
import { contacts } from '../contacts/schema.ts';
import { projects } from '../projects/schema.ts';
import { localToUtc } from '../tasks/time.ts';
import { assertCan } from './access.ts';
import { findLeadRecord } from './detail.ts';
import { normalisePhone } from './phone.ts';
import { projectLead } from './projection.ts';
import { leadEvents, leads } from './schema.ts';

/** Empty or whitespace means "clear it". Anything else is trimmed. */
const clean = (v: string | null): string | null => v?.trim() || null;

/** The instant of a wall-clock time in the client's own time zone. */
async function instantOf(tx: Tx, projectId: string, local: string): Promise<Date> {
  const [project] = await tx
    .select({ timezone: projects.timezone })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!project) throw new AppError('NOT_FOUND');
  return localToUtc(local, project.timezone);
}

const invalid = (path: string, code: string) =>
  new AppError('VALIDATION', { details: { issues: [{ path, code }] } });

/**
 * PATCH /leads/:id (L7, staff only). name, phone and email belong to the contact (every lead of that person shows the
 * change); campaign, services, product and the appointment (R18) belong to the lead. A phone is stored only as a valid E.164 number (ingest tolerates a bad one,
 * a manual edit does not). One transaction: the changes, one `edited` event naming the fields (never the values), one
 * audit row and the change feed. Saving what is already stored changes nothing and writes one audit row marked noop.
 */
export async function updateLead(
  session: ResolvedSession,
  id: string,
  body: UpdateLeadRequest,
): Promise<{ lead: StaffLeadRow; changed: boolean }> {
  const { projectId } = body;
  assertCan(session, 'lead.update', projectId);

  return withTenant(session, async (tx) => {
    const [current] = await tx
      .select({
        contactId: leads.contactId,
        campaign: leads.campaign,
        services: leads.services,
        product: leads.product,
        appointmentAt: leads.appointmentAt,
      })
      .from(leads)
      .where(and(eq(leads.id, id), eq(leads.projectId, projectId), eq(leads.isTest, false)))
      .for('update');
    if (!current) throw new AppError('NOT_FOUND');

    const [contact] = await tx
      .select({ name: contacts.name, phoneE164: contacts.phoneE164, email: contacts.email })
      .from(contacts)
      .where(and(eq(contacts.id, current.contactId), eq(contacts.projectId, projectId)));
    if (!contact) throw new AppError('NOT_FOUND');

    const contactPatch: ContactDetailsPatch = {};
    const leadPatch: Partial<
      Pick<typeof leads.$inferInsert, 'campaign' | 'services' | 'product' | 'appointmentAt'>
    > = {};
    const fields: string[] = [];

    if (body.name !== undefined) {
      const name = clean(body.name);
      if (name !== contact.name) {
        contactPatch.name = name;
        fields.push('name');
      }
    }
    if (body.phone !== undefined) {
      const raw = clean(body.phone);
      let phoneE164: string | null = null;
      if (raw) {
        const [project] = await tx
          .select({ city: projects.city })
          .from(projects)
          .where(eq(projects.id, projectId));
        const phone = normalisePhone(raw, project?.city);
        if (!phone?.valid) throw invalid('phone', 'phone_invalid');
        phoneE164 = phone.e164;
      }
      if (phoneE164 !== contact.phoneE164) {
        contactPatch.phoneE164 = phoneE164;
        fields.push('phone');
      }
    }
    if (body.email !== undefined) {
      const raw = clean(body.email);
      const email = raw ? (normaliseEmail(raw) ?? null) : null;
      if (raw && !email) throw invalid('email', 'email_invalid');
      if (email !== contact.email) {
        contactPatch.email = email;
        fields.push('email');
      }
    }
    for (const key of ['campaign', 'services', 'product'] as const) {
      const raw = body[key];
      if (raw === undefined || clean(raw) === current[key]) continue;
      leadPatch[key] = clean(raw);
      fields.push(key);
    }
    if (body.appointment !== undefined) {
      const at = body.appointment ? await instantOf(tx, projectId, body.appointment) : null;
      if (at?.getTime() !== current.appointmentAt?.getTime()) {
        leadPatch.appointmentAt = at;
        fields.push('appointment');
      }
    }

    // A contact that had a way to reach it keeps one: ingest, conversions and WhatsApp all match on phone or email.
    const phoneAfter = 'phoneE164' in contactPatch ? contactPatch.phoneE164 : contact.phoneE164;
    const emailAfter = 'email' in contactPatch ? contactPatch.email : contact.email;
    if ((contact.phoneE164 || contact.email) && !phoneAfter && !emailAfter) {
      throw invalid(body.phone !== undefined ? 'phone' : 'email', 'contact_needs_key');
    }

    const actor = actorOf(session);
    const entry = { actor, projectId, entity: 'lead', entityId: id };
    if (fields.length === 0) {
      await audit(tx, { ...entry, action: 'lead.updated', meta: { noop: true } });
    } else {
      await updateContactDetails(tx, projectId, current.contactId, contactPatch);
      if (Object.keys(leadPatch).length > 0) {
        await tx.update(leads).set(leadPatch).where(eq(leads.id, id));
      }
      await tx.insert(leadEvents).values({
        projectId,
        leadId: id,
        kind: 'edited',
        data: { fields },
        actorKind: actor.kind,
        actorId: session.userId,
      });
      await audit(tx, { ...entry, action: 'lead.updated', meta: { fields } });
      await emitChange(tx, 'lead', projectId, id);
    }

    const record = await findLeadRecord(tx, projectId, id);
    const one = record && projectLead(session, record);
    if (!one || one.view !== 'staff') throw new AppError('NOT_FOUND');
    return { lead: one.lead, changed: fields.length > 0 };
  });
}
