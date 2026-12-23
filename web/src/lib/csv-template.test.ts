import { describe, expect, it } from 'vitest';
import { csvTemplateText } from './csv-template.ts';

describe('csv template', () => {
  it('is a header row and two example rows', () => {
    const lines = csvTemplateText().trim().split('\r\n');
    expect(lines[0]).toBe(
      'First Name,Last Name,Title,Email,Mobile,Phone,Corporate Phone,Company Name,Notes',
    );
    expect(lines).toHaveLength(3);
    expect(lines[1]?.split(',')).toHaveLength(9);
  });
});
