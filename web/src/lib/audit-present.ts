import type { AuditEntry } from '../contracts/audit.ts';

// Who and what the audit table shows. `meta` is never read: a reason, a dataset id or an email stays off the page.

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
