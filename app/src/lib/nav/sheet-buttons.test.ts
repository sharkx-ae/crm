import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// M13 S2, the mockup and the web's Disconnect put Cancel first and the dangerous action second (M23-27).
const sheets: [file: string, cancelKey: string][] = [
  ['src/app/integration-disconnect.tsx', 'integrations.disconnect.cancel'],
  ['src/app/number-delete.tsx', 'integrations.whatsapp.delete.cancel'],
  ['src/app/website-key.tsx', 'integrations.snippet.rotateCancel'],
];

describe('the confirmation sheets (M23-27)', () => {
  it.each(sheets)('%s has Cancel before the dangerous button', (file, cancelKey) => {
    const src = readFileSync(file, 'utf8');
    const cancel = src.indexOf(`t('${cancelKey}')`);
    const danger = src.indexOf('variant="danger"');
    expect(cancel, 'Cancel button').toBeGreaterThan(-1);
    expect(danger, 'danger button').toBeGreaterThan(-1);
    expect(cancel).toBeLessThan(danger);
  });
});

describe('the new-ticket screen is for those who may create a ticket (M23-30)', () => {
  it('is wrapped in RequireRoute with ticket.create, so staff who open the link find nothing', () => {
    const src = readFileSync('src/app/support/new.tsx', 'utf8');
    expect(src).toMatch(/<RequireRoute path="\/support" action="ticket\.create">/);
    expect(src).not.toContain('RequireSession');
  });
});
