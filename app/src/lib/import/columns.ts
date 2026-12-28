import type { CsvStageResponse, CsvTarget } from '../../contracts/csv.ts';
import { t } from '../i18n/index.ts';

// What each column of the picked file becomes (M23-40). The api suggests a target for every column; a column it does not
// recognise stays on each lead as an extra field. The check before Start shows all of them, because an import cannot be
// undone.

export type ColumnRow = {
  /** Unique in the list, also when the file names two columns alike. */
  key: string;
  header: string;
  target: CsvTarget;
};

/** One row per column of the file, in the file's order, with where it goes. */
export function columnRows(stage: CsvStageResponse): ColumnRow[] {
  const seen = new Map<string, number>();
  return stage.headers.map((header) => {
    const n = (seen.get(header) ?? 0) + 1;
    seen.set(header, n);
    return { key: `${header}#${n}`, header, target: stage.suggested[header] ?? 'custom' };
  });
}

/** The words for a target, as the person reads them ("Mobile" becomes "Phone"). */
export function targetLabel(target: CsvTarget): string {
  switch (target) {
    case 'name':
      return t('integrations.import.target.name');
    case 'firstName':
      return t('integrations.import.target.firstName');
    case 'lastName':
      return t('integrations.import.target.lastName');
    case 'phone':
    case 'mobile':
      return t('integrations.import.target.phone');
    case 'corporatePhone':
      return t('integrations.import.target.corporatePhone');
    case 'email':
      return t('integrations.import.target.email');
    case 'title':
      return t('integrations.import.target.title');
    case 'company':
      return t('integrations.import.target.company');
    case 'notes':
      return t('integrations.import.target.notes');
    case 'ignore':
      return t('integrations.import.target.ignore');
    case 'custom':
      return t('integrations.import.target.custom');
  }
}
