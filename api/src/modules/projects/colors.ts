// Client colours are YAN CRM palette colours only (skills/yan-crm-brand-guidelines tokens.json: Blue, Violet, Rose, Mist,
// Indigo; R3 P3). Clients created before the rebrand keep the SHARKX hex they were stored with; the web app shows those
// as the matching palette colour (web/src/lib/design/avatar.ts), so no data changes.
export const PROJECT_COLORS = ['#5b6cff', '#a07cf8', '#f287b7', '#e6e5ff', '#292b6f'] as const;

/**
 * The stored colour, or a stable token picked from the project id when none is stored. Derived from the id (not a
 * row position) because row-level security shows each viewer a different set of rows.
 */
export function colorFor(projectId: string, stored: string | null): string {
  if (stored) return stored;
  let sum = 0;
  for (const ch of projectId.replaceAll('-', '')) sum += Number.parseInt(ch, 16);
  return PROJECT_COLORS[sum % PROJECT_COLORS.length] as string;
}
