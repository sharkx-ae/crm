// The client-settings tabs that exist today, in order (shared by the server redirect and the client tab bar).
// Each spec adds its tab here when its page lands: Client users (F10a), Lead qualification (F10b), and so on.
export const SETTINGS_TABS = [
  { slug: 'client-users', labelKey: 'tab.clientUsers' },
  { slug: 'qualification', labelKey: 'tab.qualification' },
  { slug: 'conversion', labelKey: 'tab.conversion' },
  { slug: 'hours', labelKey: 'tab.hours' },
  { slug: 'automation', labelKey: 'tab.automation' },
  { slug: 'stages', labelKey: 'tab.stages' },
] as const;
