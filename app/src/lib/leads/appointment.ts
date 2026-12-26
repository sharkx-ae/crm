// The appointment is stored as a UTC instant and shown in the CLIENT PROJECT's time zone, as the web does, so the phone
// and the portal never disagree about the hour (M10 S9).
export function appointmentLabel(iso: string | null, timeZone: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  };
  try {
    return new Intl.DateTimeFormat('en-GB', { ...options, timeZone }).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-GB', options).format(d); // a zone this engine does not know
  }
}
