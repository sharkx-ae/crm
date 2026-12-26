// The client-settings tabs that exist today, in order (shared by the server redirect and the client tab bar).
// Each spec adds its tab here when its page lands: Client users (F10a), Lead qualification (F10b), and so on.
export const SETTINGS_TABS = [
  { slug: 'client-users', icon: 'users', labelKey: 'tab.clientUsers' },
  { slug: 'qualification', icon: 'shieldcheck', labelKey: 'tab.qualification' },
  { slug: 'conversion', icon: 'zap', labelKey: 'tab.conversion' },
  { slug: 'client-type', icon: 'briefcase', labelKey: 'tab.type' },
  { slug: 'hours', icon: 'clock', labelKey: 'tab.hours' },
  { slug: 'stages', icon: 'board', labelKey: 'tab.stages' },
] as const;
