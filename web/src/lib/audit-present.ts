import type { AuditEntry, AuditPage } from '../contracts/audit.ts';

// Who and what the audit table shows. The api row also carries `meta`, a role and entity ids. Those stay on the
// server: a client component would otherwise ship them to the browser even when the table never renders them.

type ActorEntry = Pick<AuditEntry, 'actorKind' | 'actorName' | 'projectName'>;

export type ActorTranslator = (
  key: 'system' | 'unknown' | 'clientUser',
  values?: { name: string; client: string },
) => string;

/** Staff: their name. A client user: "Client user (name, client)". The system: "System". */
export function actorLine(entry: ActorEntry, t: ActorTranslator): string {
  if (entry.actorKind === 'system') return t('system');
  const name = entry.actorName?.trim() ?? '';
  if (!name) return t('unknown');
  if (entry.actorKind === 'client') {
    const client = entry.projectName?.trim() ?? '';
    if (client) return t('clientUser', { name, client });
    return name;
  }
  return name;
}

export type ActionCatalog = {
  (key: never): string;
  has: (key: never) => boolean;
};

/** The catalog sentence, or the raw `noun.verb` when this build has no sentence for it. */
export function actionLabel(action: string, t: ActionCatalog): string {
  return t.has(action as never) ? t(action as never) : action;
}

/** One row the table can render. No `meta`, role, entity or entity id. */
export type AuditRowView = {
  id: string;
  at: string;
  actorKind: AuditEntry['actorKind'];
  actorId: string | null;
  actorName: string | null;
  projectId: string | null;
  projectName: string | null;
  action: string;
};

export type AuditTable = {
  entries: AuditRowView[];
  nextCursor: string | null;
};

/** Copies the columns the screen shows. A spread of the api row would keep `meta`. */
export function toAuditTable(page: AuditPage): AuditTable {
  return {
    nextCursor: page.nextCursor,
    entries: page.entries.map((entry) => ({
      id: entry.id,
      at: entry.at,
      actorKind: entry.actorKind,
      actorId: entry.actorId,
      actorName: entry.actorName,
      projectId: entry.projectId,
      projectName: entry.projectName,
      action: entry.action,
    })),
  };
}
