import { describe, expect, it } from 'vitest';
import { appointmentLabel } from './appointment.ts';

describe('appointmentLabel', () => {
  it('is empty when there is no appointment or the value is not a date', () => {
    expect(appointmentLabel(null, 'UTC')).toBeNull();
    expect(appointmentLabel('not a date', 'UTC')).toBeNull();
  });

  it('shows the instant in the project zone, not the phone zone', () => {
    const iso = '2026-12-28T20:30:00.000Z';
    expect(appointmentLabel(iso, 'Asia/Dubai')).toContain('00:30'); // 29 Dec, UTC+4
    expect(appointmentLabel(iso, 'Asia/Dubai')).toContain('29');
    expect(appointmentLabel(iso, 'UTC')).toContain('20:30');
  });

  it('falls back to the engine zone for an unknown zone name', () => {
    expect(appointmentLabel('2026-12-28T20:30:00.000Z', 'Mars/Base')).not.toBeNull();
  });
});
