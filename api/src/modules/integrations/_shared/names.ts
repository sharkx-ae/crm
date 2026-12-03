// F9b: field names and types the form platforms share (LinkedIn and Snapchat forms split a person's name in two).

/** What `mapping` targets a field type means by default. Anything else is kept as a custom answer. */
export const defaultTarget = (type: string | null): 'name' | 'email' | 'phone' | 'custom' => {
  const t = (type ?? '').toUpperCase();
  if (t === 'FULL_NAME' || t === 'NAME') return 'name';
  if (t === 'EMAIL') return 'email';
  if (t === 'PHONE_NUMBER' || t === 'PHONE') return 'phone';
  return 'custom';
};

const FIRST = 'FIRST_NAME';
const LAST = 'LAST_NAME';
export const FULL = 'FULL_NAME';

/**
 * `FIRST_NAME` and `LAST_NAME` become one `FULL_NAME` answer, put where the first of them was, so the contact gets one name.
 * It makes no difference whether both were answered, or the form asks for only one: whichever is there becomes the name.
 * A form that already has `FULL_NAME` is returned as it is.
 */
export function collapseName<T extends { name: string; value: string }>(
  fields: T[],
): { name: string; value: string }[] {
  const find = (k: string) => fields.find((f) => f.name.toUpperCase() === k);
  const first = find(FIRST);
  const last = find(LAST);
  if ((!first && !last) || find(FULL)) return fields.map((f) => ({ name: f.name, value: f.value }));
  const full = [first?.value, last?.value]
    .map((v) => (v ?? '').trim())
    .filter(Boolean)
    .join(' ');
  const out: { name: string; value: string }[] = [];
  let placed = false;
  for (const f of fields) {
    if (f === first || f === last) {
      if (!placed) out.push({ name: FULL, value: full });
      placed = true;
    } else out.push({ name: f.name, value: f.value });
  }
  return out;
}

/** The same rule for the form's question list (the mapping step), so mapping keys equal the answer keys. */
export function collapseFieldKeys(
  fields: { key: string; type: string | null }[],
): { key: string; type: string | null }[] {
  const has = (k: string) => fields.some((f) => f.key.toUpperCase() === k);
  if ((!has(FIRST) && !has(LAST)) || has(FULL)) return fields;
  const out: { key: string; type: string | null }[] = [];
  let placed = false;
  for (const f of fields) {
    const k = f.key.toUpperCase();
    if (k === FIRST || k === LAST) {
      if (!placed) out.push({ key: FULL, type: FULL });
      placed = true;
    } else out.push(f);
  }
  return out;
}
