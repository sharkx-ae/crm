import { describe, expect, it } from 'vitest';
import { breakdown, clientBreakdown } from '../reports/fixture.ts';
import { reportCsvText } from './build-report.ts';

describe("the Reports file from the screen's answer", () => {
  it('starts with the UTF-8 mark and the web header', () => {
    const csv = reportCsvText(breakdown());
    expect(
      csv.startsWith(
        '\uFEFFBreakdown,Name,Leads,Share,New,MQL,SQL,Not qualified,MQL rate,SQL rate,Median first reply,Change\r\n',
      ),
    ).toBe(true);
  });

  it('names campaigns as the cards do, and never prints a raw id', () => {
    const csv = reportCsvText(breakdown());
    expect(csv).toContain('Campaign,Two-bedroom launch');
    expect(csv).toContain('Campaign,Campaign ending in 4821');
    expect(csv).not.toContain('1234564821');
  });

  it('has an Owner section for staff and none for a client user', () => {
    expect(reportCsvText(breakdown())).toContain('\r\nOwner,');
    expect(reportCsvText(clientBreakdown())).not.toContain('Owner,');
  });
});
